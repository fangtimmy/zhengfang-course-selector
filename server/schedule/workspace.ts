import { ApiError, type Progress } from "../jobs";
import { Courses, courseKey } from "../client/courses";
import type { TeachingClass } from "../client/parse";
import { catalog, defaults } from "./catalog";
import { normalize, ruleDocument, specs, status, type RuleDocument } from "./rules";
import type { Ranking } from "./solver";
import type { Command } from "./worker";

interface Item {
  categoryId: number;
  kchId: string;
  courseName?: string;
  credits?: number;
  classNo?: string;
  pinnedClassNos?: string[];
  required?: boolean;
}
interface Choice {
  key: string;
  categoryId: number;
  kchId: string;
  courseName: string;
  credits: number;
  required: boolean;
  pinnedClassNos: string[];
  source: string;
}
export interface Candidate extends Choice {
  classes: (TeachingClass & { classLabel: string; currentStatus: "selected" | "pending" | null })[];
  classesLoaded: boolean;
  classesLoadedAt: number | null;
  stale: boolean;
  classCount: number;
}
const hard = (doc: RuleDocument) =>
  JSON.stringify(doc.rules.filter((r) => r.enabled && specs.get(r.type)?.kind === "hard"));
const catalogs = {
  rules: catalog,
  weekdays: [..."一二三四五六日"].map((d, i) => ({ value: i + 1, label: "周" + d })),
  periods: 13,
  maxWeek: 19,
  weeks: [
    { value: "all", label: "全部周" },
    { value: "odd", label: "单周" },
    { value: "even", label: "双周" },
  ],
};

export class Workspace {
  private choices = new Map<string, Choice>();
  private rules = ruleDocument.parse(defaults);
  private worker?: Worker;
  private ranking?: Ranking;
  constructor(private courses: Courses) {}
  invalidate() {
    this.worker?.terminate();
    this.worker = undefined;
    this.ranking = undefined;
  }
  private candidate(item: Choice): Candidate {
    const loaded = this.courses.sections.get(item.key);
    const entries = this.courses.table.entries.filter((e) => e.kchId === item.kchId);
    const classes = (loaded?.classes || []).map((cls, i) => {
      const current = entries.find(
        (e) =>
          (e.jxbId && e.jxbId === cls.jxbId) ||
          (e.doJxbId && e.doJxbId === cls.doJxbId) ||
          (e.classNo && e.classNo === cls.classNo),
      );
      const label = current?.classNo || cls.classNo;
      return {
        ...cls,
        classLabel: label && label.length <= 12 ? label : `教学班 ${i + 1}`,
        currentStatus: current ? status(current) : null,
      };
    });
    return {
      ...item,
      classes,
      classCount: classes.length,
      classesLoaded: !!loaded,
      classesLoadedAt: loaded ? loaded.loadedAt / 1000 : null,
      stale: !!loaded && Date.now() - loaded.loadedAt > 600000,
    };
  }
  state() {
    const { maxCredit: max, currentCredit: current } = this.courses.table;
    return {
      candidates: [...this.choices.values()].map((item) => this.candidate(item)),
      rules: this.rules,
      catalogs,
      credit: { max, current, remaining: Math.max(0, max - current) },
      latestPlan: this.ranking?.planId,
    };
  }
  async add(
    p: Progress,
    body: { fromTimetable?: boolean; statuses?: string[]; items?: Item[]; selection?: { includes: Item[] } },
  ) {
    const entries = body.fromTimetable
      ? this.courses.table.entries.filter((e) => !body.statuses || body.statuses.includes(status(e)))
      : [];
    const unresolved = new Map(
      entries.map((e) => [e.kchId, { kchId: e.kchId, courseName: e.name, categoryId: e.categoryId }]),
    );
    const items = [...(body.items || []), ...(body.selection?.includes || [])];
    for (const entry of unresolved.values()) {
      const categoryId = this.courses.knownCategory(entry.kchId, entry.categoryId);
      if (categoryId == null) continue;
      items.push({ categoryId, kchId: entry.kchId });
      unresolved.delete(entry.kchId);
    }
    if (unresolved.size) {
      const categories = this.courses.categories.filter((c) =>
        [...unresolved.values()].some((e) => e.categoryId == null || e.categoryId === c.id),
      );
      for await (const course of this.courses.all(p, categories)) {
        const target = unresolved.get(course.kchId);
        if (!target || (target.categoryId != null && target.categoryId !== course.categoryId)) continue;
        unresolved.delete(course.kchId);
        items.push(course);
        if (!unresolved.size) break;
      }
    }
    const pending = new Map<string, Choice>();
    for (const item of items) {
      const { categoryId, kchId } = item;
      const info = this.courses.info(categoryId, kchId);
      const key = courseKey(categoryId, kchId);
      const prev = this.choices.get(key);
      const pins = item.classNo
        ? [...(pending.get(key)?.pinnedClassNos || []), item.classNo]
        : item.pinnedClassNos || [];
      pending.set(key, {
        key,
        categoryId,
        kchId,
        courseName: info.courseName,
        credits: item.credits ?? prev?.credits ?? info.creditValue ?? 0,
        required: item.required ?? prev?.required ?? true,
        pinnedClassNos: [...new Set(pins)],
        source: body.fromTimetable ? "timetable" : "tree",
      });
    }
    const added = [...pending.keys()].filter((k) => !this.choices.has(k)).length;
    if (this.choices.size + added > 30) throw new ApiError("排课候选最多 30 门");
    for (const [k, v] of pending) this.choices.set(k, v);
    this.invalidate();
    return {
      added,
      updated: pending.size - added,
      unresolved: [...unresolved.values()],
      state: this.state(),
    };
  }
  modify(
    action: "remove" | "clear" | "update",
    data: { key?: string; credits?: number; required?: boolean; pinnedClassNos?: string[] },
  ) {
    const key = data.key || "";
    if (action === "clear") this.choices.clear();
    else if (action === "remove") this.choices.delete(key);
    else {
      const item = this.choices.get(key);
      if (!item) throw new ApiError("候选课程不存在");
      this.choices.set(key, { ...item, ...data, key });
    }
    this.invalidate();
    return { state: this.state() };
  }
  async load(p: Progress, refresh = false) {
    const list = [...this.choices.values()].filter((c) => refresh || !this.courses.sections.has(c.key));
    const failed: { key: string; error: string }[] = [];
    if (list.length) this.invalidate();
    for (const [i, item] of list.entries()) {
      await p.checkpoint();
      p.report(item.courseName, i, list.length);
      try {
        await this.courses.classes(p.signal, item.categoryId, item.kchId, refresh);
      } catch (error) {
        p.signal.throwIfAborted();
        if (error instanceof ApiError && error.code === "session_expired") throw error;
        failed.push({ key: item.key, error: String(error) });
      }
    }
    return { loaded: list.length - failed.length, failed, state: this.state() };
  }
  private send<T>(command: Command, p: Progress) {
    const worker = this.worker!;
    return new Promise<T>((resolve, reject) => {
      const abort = () => {
        this.invalidate();
        reject(p.signal.reason);
      };
      p.signal.addEventListener("abort", abort, { once: true });
      worker.onmessage = (event) => {
        p.signal.removeEventListener("abort", abort);
        resolve(event.data);
      };
      worker.onerror = (event) => {
        p.signal.removeEventListener("abort", abort);
        this.invalidate();
        reject(new Error(event.message));
      };
      worker.postMessage(command);
    });
  }
  async save(p: Progress, doc: RuleDocument, id?: string) {
    const rules = normalize(doc);
    if (id && id === this.ranking?.planId && hard(rules) === hard(this.rules)) {
      p.report("正在按偏好重新排序");
      this.ranking = await this.send<Ranking>({ rules }, p);
    } else this.invalidate();
    this.rules = rules;
    return { rules, ranking: this.ranking };
  }
  async page(p: Progress, planId: string, offset: number) {
    if (!this.ranking || planId !== this.ranking.planId || offset > this.ranking.totalFamilies)
      throw new ApiError("方案已过期，请重新生成", "stale_plan", 409);
    return { planId, plans: await this.send<Ranking["plans"]>({ offset }, p) };
  }
  async solve(p: Progress, opts: { rules?: RuleDocument; maxSolutions?: number; timeBudgetMs?: number }) {
    const rules = normalize(opts.rules || this.rules);
    const candidates = this.state().candidates;
    if (!candidates.length || candidates.some((c) => !c.classesLoaded))
      throw new ApiError("请添加候选并加载教学班");
    if (this.courses.table.stale) throw new ApiError("请先刷新课表确认选课状态");
    this.invalidate();
    this.rules = rules;
    p.report("正在搜索可行方案并计算偏好");
    this.worker = new Worker(new URL("./worker.ts", import.meta.url).href);

    this.ranking = await this.send<Ranking>(
      {
        input: {
          candidates,
          rules,
          table: this.courses.table,
          maxSolutions: opts.maxSolutions ?? 8000,
          timeBudgetMs: opts.timeBudgetMs ?? 700,
        },
      },
      p,
    );
    return this.ranking;
  }
}
export type ScheduleState = ReturnType<Workspace["state"]>;
