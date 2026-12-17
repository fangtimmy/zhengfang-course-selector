import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context.jsx";
import { state } from "../../app/state.js";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardPanel } from "../../components/ui/card";
import { Play, RefreshCw } from "lucide-react";

export function ExecuteTab() {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const schedule = snap.schedule;
  const plans = schedule.plans || [];
  const selected = schedule.selectedPlanIndex ?? 0;
  const plan = plans.find((item) => item.index === selected) || plans[0];
  const execution = schedule.execution;
  const results = execution?.results || [];
  const okCount = results.filter((item) => item.ok).length;

  if (!plan) {
    return (
      <div className="flex h-full flex-col items-start gap-2 p-3 text-[12px] text-muted-foreground">
        <div>还没有方案。</div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            state.schedule.activeView = "plans";
          }}
        >
          去「方案」页求解
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-auto p-2">
      <Card>
        <CardPanel className="flex flex-col gap-2 p-3 text-[12px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>当前方案</span>
            <Badge size="sm" variant="secondary">方案 {plan.index + 1}</Badge>
            <span className="text-muted-foreground">
              {plan.metrics?.credits} 学分 · {plan.metrics?.courseCount} 门
            </span>
            <Button
              className="ms-auto"
              size="xs"
              variant="ghost"
              onClick={() => {
                state.schedule.activeView = "plans";
              }}
            >
              换一个方案
            </Button>
          </div>
          <div className="text-[11px] text-muted-foreground">
            逐门选课会立刻向教务提交选课请求，按「可选班少、余量小」的顺序依次尝试，某个班失败会自动换该课的备选教学班。
            生成抢课任务则把整份方案交给抢课调度器持续重试，适合还没到选课时间的场景。
          </div>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" onClick={() => app.schedule.execute("select", plan.index).catch(app.showError)}>
              <Play aria-hidden="true" />按方案逐门选课
            </Button>
            <Button size="sm" variant="outline" onClick={() => app.schedule.execute("grab", plan.index).catch(app.showError)}>
              <RefreshCw aria-hidden="true" />生成抢课任务
            </Button>
          </div>
        </CardPanel>
      </Card>

      {execution ? (
        <Card>
          <CardPanel className="flex flex-col gap-1.5 p-3 text-[12px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{execution.mode === "select" ? "选课结果" : "抢课任务"}</span>
              {execution.mode === "select" ? (
                <Badge size="sm" variant={okCount === results.length ? "success" : "warning"}>
                  {okCount}/{results.length} 成功
                </Badge>
              ) : null}
              <span className="text-muted-foreground">{execution.message}</span>
            </div>
            {execution.mode === "select" && results.length ? (
              <div className="flex flex-col overflow-hidden rounded-md border border-border text-[11px]">
                {results.map((item) => (
                  <div
                    key={item.courseKey}
                    className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1.5 border-b border-border/40 px-2 py-0.5 last:border-b-0"
                  >
                    <Badge size="sm" variant={item.ok ? "success" : "error"}>{item.ok ? "成功" : "失败"}</Badge>
                    <span className="truncate">{item.courseName}</span>
                    <span className="whitespace-nowrap text-muted-foreground">
                      {item.ok ? `${item.classNo} · ${item.teacherName || "-"}` : item.message}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </CardPanel>
        </Card>
      ) : null}
    </div>
  );
}
