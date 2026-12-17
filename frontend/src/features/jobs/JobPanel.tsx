import { useEffect, useState } from "react";
import { useSnapshot } from "valtio";
import { Activity, CheckCircle2, X, CircleAlert, Clock3, Ban, LoaderCircle } from "lucide-react";
import { isActive, type Job } from "../../../../shared/jobs";
import { tasks } from "../../api/tasks";
import { cancelJob } from "../../api/client";
import { useAppContext } from "../../app/app-context";
import { PanelHeader } from "../../components/Panel";
import { Button } from "../../components/ui/button";

const states = {
  queued: [Clock3, "排队中"],
  running: [LoaderCircle, "运行中"],
  succeeded: [CheckCircle2, "完成"],
  failed: [CircleAlert, "失败"],
  cancelled: [Ban, "已取消"],
} as const;
function useClock(active: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
function JobRow({ job, now }: { job: Job; now: number }) {
  const app = useAppContext();
  const [Icon, label] = states[job.status];
  const elapsed = Math.max(0, (job.endedAt ?? now) - job.queuedAt);
  const seconds = elapsed < 1000 && job.endedAt ? elapsed + " ms" : Math.floor(elapsed / 1000) + " 秒";
  const progress = job.total ? `${job.completed ?? 0} / ${job.total}` : "";
  return (
    <li className="job-row" data-status={job.status}>
      <Icon className="size-4 job-icon" aria-label={label} />
      <div className="min-w-0">
        <div className="job-title">
          <strong>{job.name}</strong>
          <span>{seconds}</span>
        </div>
        <div className="job-detail">
          <span>{job.status === "queued" ? `排队第 ${job.position} 位` : job.message}</span>
          {isActive(job) && <span>{progress}</span>}
        </div>
        {job.status === "running" && (
          <progress
            aria-label={job.name}
            max={job.total || 1}
            value={job.total ? job.completed : undefined}
          />
        )}
      </div>
      {job.cancellable && (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={"取消" + job.name}
          title="取消"
          onClick={() => cancelJob(job.id).catch(app.showError)}
        >
          <X />
        </Button>
      )}
    </li>
  );
}
export function JobPanel() {
  const { items, connected } = useSnapshot(tasks);
  const active = items.filter(isActive).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const done = items.filter((j) => !isActive(j)).sort((a, b) => b.endedAt! - a.endedAt!);
  const now = useClock(!!active.length);
  return (
    <section className="activity-shell">
      <PanelHeader icon={Activity} title="任务队列">
        <span className="text-xs text-muted-foreground" role="status">
          {!connected ? "正在连接…" : active.length ? `${active.length} 个进行中` : "空闲"}
        </span>
      </PanelHeader>
      {items.length ? (
        <ul className="job-list">
          {[...active, ...done].map((job) => (
            <JobRow key={job.id} job={job} now={now} />
          ))}
        </ul>
      ) : (
        <div className="panel-empty">暂无任务</div>
      )}
    </section>
  );
}
export function TaskStatus({ login = false }: { login?: boolean }) {
  const { items, connected } = useSnapshot(tasks);
  const job = items.find((j) => isActive(j) && (!login || j.name.endsWith("登录")));
  const now = useClock(!!job);
  if (!job) return null;
  return (
    <span role="status" className="task-status">
      <LoaderCircle className="size-3.5 animate-spin" />
      {connected ? job.message : "正在重连"}
      {job.total ? ` ${job.completed}/${job.total}` : ""} ·{" "}
      {Math.max(0, Math.floor((now - job.queuedAt) / 1000))} 秒
    </span>
  );
}
