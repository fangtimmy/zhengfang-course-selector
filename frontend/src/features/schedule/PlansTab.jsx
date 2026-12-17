import { useState } from "react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context.jsx";
import { state } from "../../app/state.js";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card, CardPanel } from "../../components/ui/card";
import { Spinner } from "../../components/ui/spinner";
import { cx } from "../../shared/utils.js";
import { SlotGrid } from "./SlotGrid.jsx";
import { CalendarRange, CircleHelp, Play, RefreshCw, Wand2 } from "lucide-react";

function PlanCard({ plan, active, onSelect }) {
  const app = useAppContext();
  const [showReasons, setShowReasons] = useState(false);
  const metrics = plan.metrics || {};
  const reasons = plan.explanations || {};
  const names = new Map((plan.items || []).map((item) => [item.courseKey, item.courseName]));

  return (
    <Card className={cx(active && "border-primary")}>
      <CardPanel className="flex flex-col gap-1.5 p-2">
        <div className="flex items-center gap-1.5">
          <Button
            className="min-w-0 flex-1 justify-start"
            variant="ghost"
            onClick={onSelect}
          >
            <Badge size="sm" variant={active ? "default" : "secondary"}>方案 {plan.index + 1}</Badge>
            <span className="text-[12px]">{metrics.credits} 学分 · {metrics.courseCount} 门</span>
            <span className="text-[11px] text-muted-foreground">
              早八 {metrics.earlyCount} · 晚课 {metrics.lateCount ?? 0} · 空天 {metrics.freeDays}
            </span>
            {plan.variantCount > 1 ? (
              <Badge size="sm" variant="outline">{plan.variantCount} 个同课表变体</Badge>
            ) : null}
            {plan.diffFromBest > 0 ? (
              <Badge size="sm" variant="outline">与方案 1 差 {plan.diffFromBest} 门</Badge>
            ) : null}
          </Button>
        </div>

        {active ? (
          <div className="flex flex-col gap-1.5">
            {(plan.warnings || []).map((warning) => (
              <div key={warning} className="text-[11px] text-warning-foreground">⚠ {warning}</div>
            ))}
            <div className="flex flex-col items-start gap-3 md:flex-row">
              <SlotGrid items={plan.items} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-auto max-h-[300px]">
                {plan.items.map((item) => (
                  <div
                    key={item.courseKey}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-1 border-b border-border/50 pb-0.5 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="truncate">{item.courseName}</div>
                      <div className="truncate text-muted-foreground">{item.sksj || "无固定时段"}</div>
                    </div>
                    <div className="whitespace-nowrap text-right">
                      <div className="flex items-center justify-end gap-1">
                        {item.isCurrent ? <Badge size="sm" variant="info">当前</Badge> : null}
                        <span>{item.classLabel}</span>
                        {item.alternateCount ? <Badge size="sm" variant="outline">备选 {item.alternateCount}</Badge> : null}
                      </div>
                      <div className="text-muted-foreground">
                        {item.teacherName || "-"} · {item.selectedCount}/{item.capacity}
                      </div>
                    </div>
                  </div>
                ))}
                {(plan.skipped || []).length > 0 ? (
                  <div className="text-[11px] text-muted-foreground">
                    放弃：{plan.skipped.map((item) => item.courseName).join("、")}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <Button size="sm" onClick={() => app.schedule.execute("select", plan.index).catch(app.showError)}>
                <Play aria-hidden="true" />按方案逐门选课
              </Button>
              <Button size="sm" variant="outline" onClick={() => app.schedule.execute("grab", plan.index).catch(app.showError)}>
                <RefreshCw aria-hidden="true" />生成抢课任务
              </Button>
              {Object.keys(reasons).length ? (
                <Button size="sm" variant="ghost" onClick={() => setShowReasons(!showReasons)}>
                  <CircleHelp aria-hidden="true" />为什么是这个班
                </Button>
              ) : null}
            </div>

            {showReasons ? (
              <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/30 p-2 text-[11px]">
                {Object.entries(reasons).map(([courseKey, rows]) => (
                  <div key={courseKey}>
                    <div className="font-medium">{names.get(courseKey) || courseKey}</div>
                    <ul className="ps-3 text-muted-foreground">
                      {(rows || []).map((row, index) => (
                        <li key={`${row.classNo}-${index}`}>
                          {row.classNo || "无班号"}：{row.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </CardPanel>
    </Card>
  );
}

export function PlansTab() {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const schedule = snap.schedule;
  const plans = schedule.plans || [];
  const meta = schedule.planMeta;
  const selected = schedule.selectedPlanIndex ?? 0;
  const candidates = schedule.candidates || [];
  const unloaded = candidates.filter((candidate) => !candidate.classesLoaded).length;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          disabled={schedule.solving || !candidates.length || Boolean(unloaded)}
          onClick={() => app.schedule.solve().catch(app.showError)}
        >
          {schedule.solving ? <Spinner /> : <Wand2 aria-hidden="true" />}求解
        </Button>
        {unloaded ? (
          <Badge size="sm" variant="warning">还有 {unloaded} 门没拉教学班</Badge>
        ) : null}
        {meta?.totalFamilies ? (
          <span className="inline-flex items-center gap-1 text-[12px] text-muted-foreground">
            <CalendarRange aria-hidden="true" className="size-3.5" />
            共 {meta.totalSolutions}{meta.truncated ? "+" : ""} 个可行解 · {meta.totalFamilies} 个方案族 · {meta.solveMs}ms · 节点 {meta.nodes}
          </span>
        ) : null}
      </div>

      <div className="text-[12px] text-muted-foreground">
        {schedule.status || "先添加候选课程并拉取教学班，然后求解。"}
      </div>

      {plans.length > 0 ? (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-auto pr-1">
          {plans.map((plan) => (
            <PlanCard
              key={plan.index}
              active={plan.index === selected}
              plan={plan}
              onSelect={() => {
                state.schedule.selectedPlanIndex = plan.index;
              }}
            />
          ))}
        </div>
      ) : meta ? (
        <div className="flex flex-col gap-1 text-[12px]">
          <div className="text-destructive">{meta.infeasibleReason || "没有可行方案"}</div>
          {(meta.analysis?.blockedCourses || []).map((item) => (
            <div key={item.courseKey} className="text-muted-foreground">· {item.courseName}：{item.detail}</div>
          ))}
          {(meta.analysis?.removableCourses || []).map((item) => (
            <div key={item.courseKey} className="text-muted-foreground">· 去掉 {item.courseName} 后可行</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
