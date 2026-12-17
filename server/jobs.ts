import { isActive, type Job } from "../shared/jobs";

export class ApiError extends Error {
  constructor(
    message: string,
    public code = "invalid_request",
    public status = 400,
  ) {
    super(message);
  }
}
export interface Progress {
  signal: AbortSignal;
  report(message: string, completed?: number, total?: number): void;
  checkpoint(): Promise<void>;
}
export type Operation = (progress: Progress) => Promise<unknown>;
export type Priority = "enrollment" | "normal" | "bulk";
interface Work {
  key: string;
  priority: Priority;
  controller: AbortController;
  task: Job;
  run: Operation;
  done: Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  retain: boolean;
}
const cancelled = () => new ApiError("操作已取消", "cancelled", 409);
const order = { enrollment: 0, normal: 1, bulk: 2 };

// One writer owns the session. Bulk reads yield between upstream requests.
export class JobQueue {
  private pending: Work[] = [];
  private active = new Map<string, Work>();
  private history = new Map<string, Job>();
  private results = new Map<string, unknown>();
  private draining = false;
  constructor(private publish: (job: Job) => void) {}

  snapshot() {
    return [...this.history.values()].reverse();
  }
  get(id: string) {
    const job = this.history.get(id);
    if (!job) throw new ApiError("找不到任务或结果已过期", "not_found", 404);
    return { ...job, result: this.results.get(id) };
  }
  enqueue(key: string, name: string, run: Operation, priority: Priority = "normal", retain = false) {
    const same = this.active.get(key);
    if (same && !same.controller.signal.aborted) {
      same.retain ||= retain;
      return same;
    }
    if (this.pending.length >= 64) throw new ApiError("队列已满，请稍后再试", "busy", 429);
    const task: Job = {
      id: crypto.randomUUID(),
      name,
      status: "queued",
      message: "等待执行",
      queuedAt: Date.now(),
      cancellable: true,
    };
    const deferred = Promise.withResolvers<unknown>();
    const work: Work = {
      key,
      task,
      run,
      priority,
      controller: new AbortController(),
      retain,
      done: deferred.promise,
      resolve: deferred.resolve,
      reject: deferred.reject,
    };
    // Async API clients only consume the stored result.
    work.done.catch(() => {});
    this.active.set(key, work);
    this.history.set(task.id, task);
    this.pending.push(work);
    this.pending.sort((a, b) => order[a.priority] - order[b.priority]);
    this.positions();
    if (!this.draining) void this.drain();
    return work;
  }
  cancel(id: string) {
    const work = [...this.active.values()].find((w) => w.task.id === id);
    if (!work?.task.cancellable) throw new ApiError("任务已结束或已开始提交", "not_cancellable", 409);
    work.controller.abort(cancelled());
    if (work.task.status === "queued") {
      this.pending.splice(this.pending.indexOf(work), 1);
      this.finish(work, cancelled());
      this.positions();
    }
    return work.task;
  }
  reset() {
    for (const work of [...this.pending]) this.cancel(work.task.id);
    for (const work of this.active.values()) {
      if (work.priority === "bulk") work.controller.abort(cancelled());
    }
    this.results.clear();
    for (const [id, task] of this.history) if (!isActive(task)) this.history.delete(id);
  }
  private positions() {
    this.pending.forEach(({ task }, index) => {
      if (task.position === index + 1) return;
      task.position = index + 1;
      this.publish(task);
    });
  }
  private async drain() {
    this.draining = true;
    try {
      while (this.pending.length) await this.next();
    } finally {
      this.draining = false;
    }
  }
  private async next() {
    const work = this.pending.shift()!;
    this.positions();
    const {
      task,
      controller: { signal },
    } = work;
    task.position = undefined;
    task.startedAt = Date.now();
    task.status = "running";
    task.cancellable = work.priority !== "enrollment";
    const report: Progress["report"] = (message, completed, total) => {
      Object.assign(task, { message, completed, total });
      this.publish(task);
    };
    report("正在处理");
    const checkpoint = async () => {
      signal.throwIfAborted();
      while (this.pending[0]?.priority === "enrollment" && work.priority !== "enrollment") {
        await this.next();
        signal.throwIfAborted();
      }
    };
    try {
      const result = await work.run({ signal, report, checkpoint });
      signal.throwIfAborted();
      if (work.retain) this.results.set(task.id, structuredClone(result));
      this.finish(work, undefined, result);
    } catch (error) {
      this.finish(
        work,
        signal.aborted ? cancelled() : error instanceof Error ? error : new Error(String(error)),
      );
    }
  }
  private finish(work: Work, error?: Error, result?: unknown) {
    const { task } = work;
    task.endedAt = Date.now();
    task.cancellable = false;
    if (error) {
      task.errorCode = error instanceof ApiError ? error.code : "upstream_error";
      task.status = task.errorCode === "cancelled" ? "cancelled" : "failed";
      task.message = error.message;
      work.reject(error);
    } else {
      if (task.total !== undefined) task.completed = task.total;
      task.status = "succeeded";
      task.message = "已完成";
      work.resolve(result);
    }
    if (this.active.get(work.key) === work) this.active.delete(work.key);
    for (const [id, item] of this.history) {
      if (this.history.size <= 60) break;
      if (isActive(item)) continue;
      this.history.delete(id);
      this.results.delete(id);
    }
    this.publish(task);
  }
}
