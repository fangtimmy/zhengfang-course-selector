import type { View, Plan, PlanItem, Ranking, Schedule, Rule, Catalogs } from "../../app/types";
import { useState } from "react";
import { useSnapshot } from "valtio";
import { CalendarDays, CalendarX2, Check, ChevronRight, List, SlidersHorizontal, Wand2 } from "lucide-react";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import { Button } from "../../components/ui/button";
import { WeekSelect } from "../../components/WeekSelect";
import { Popover, PopoverTrigger, PopoverPopup, PopoverTitle } from "../../components/ui/popover";
import { Spinner } from "../../components/ui/spinner";
import { cx } from "../../shared/utils";
import { entryStatus } from "./ExistingCourses";
import { PreferenceComparison } from "./PreferenceComparison";
import { goTo } from "./schedule";
import { CourseDetails, PlanCourses, PlanNotes } from "./PlanCourses";
import { courseHues, CourseDot } from "../../components/WeekCourse";
import { SlotGrid } from "./SlotGrid";
import { meetingTimes, timeSummary } from "./time";

function EmptyPlans({ schedule, busy }: { schedule: View<Schedule>; busy: boolean }) {
  const app = useAppContext();
  const { planMeta: meta, candidates, rules, solving } = schedule;
  const unloaded = candidates.filter((course) => !course.classesLoaded).length;
  const active = rules.rules.filter((rule) => rule.enabled).length;
  return (
    <div className="schedule-empty">
      {solving ? <Spinner /> : meta ? <CalendarX2 /> : <CalendarDays />}
      <h3>
        {solving
          ? "正在生成方案"
          : meta
            ? "没有找到可行方案"
            : candidates.length
              ? "准备生成课表"
              : "先选择要排的课程"}
      </h3>
      {meta ? (
        <>
          <p>{meta.infeasibleReason || "请检查时间冲突、教学班范围和硬规则。"}</p>
          {meta.analysis?.blockedCourses.map((item) => (
            <p key={item.courseKey}>
              {item.courseName} · {item.detail}
            </p>
          ))}
          {!!meta.analysis?.removableCourses.length && (
            <p>
              移除其中任意一门即可排课 · {meta.analysis.removableCourses.map((c) => c.courseName).join("、")}
            </p>
          )}
        </>
      ) : (
        candidates.length > 0 && (
          <p>
            {candidates.length} 门候选课程 · 启用 {active} 条规则
            {unloaded > 0 && ` · 将先加载 ${unloaded} 门课的教学班`}
          </p>
        )
      )}
      <div className="schedule-actions">
        {(!candidates.length || meta) && (
          <Button variant="outline" onClick={() => goTo("candidates")}>
            选择候选课程
          </Button>
        )}
        {candidates.length > 0 && (
          <Button variant="outline" onClick={() => goTo("rules")}>
            <SlidersHorizontal />
            调整规则
          </Button>
        )}
        {candidates.length > 0 && !meta && (
          <Button disabled={busy} onClick={() => app.schedule.solve().catch(app.showError)}>
            <Wand2 />
            生成方案
          </Button>
        )}
      </div>
    </div>
  );
}

function preferenceMeta(plan: View<Plan>, first: View<Plan>, rules: View<Rule[]>, catalogs: View<Catalogs>) {
  const preferences = plan.preferences || [];
  if (plan.index === 0) return "";
  if (!preferences.length || !first.preferences?.length) return "";
  const index = preferences.findIndex((item, i) => item.score !== first.preferences[i]?.score);
  if (index < 0) return "";
  const preference = preferences[index];
  const rule = rules.find((item) => item.id === preference.id);
  const spec = catalogs.rules.find((item) => item.type === rule?.type);
  return `${spec?.label || "偏好"} · ${preference.text}`;
}

function PlanStrip({
  plans,
  selected,
  meta,
  occupied,
  busy,
  rules,
  catalogs,
}: {
  plans: View<Plan[]>;
  selected: number;
  meta: View<Ranking>;
  occupied: View<PlanItem[]>;
  busy: boolean;
  rules: View<Rule[]>;
  catalogs: View<Catalogs>;
}) {
  const app = useAppContext();
  const more = plans.length < meta.totalFamilies;
  const first = plans[0];
  return (
    <aside className="plan-strip" aria-label="可选方案">
      <div
        className="plan-strip-overview"
        title={meta.totalSolutions + " 个可行选班组合 · " + meta.solveMs + " ms"}
      >
        {meta.totalFamilies} 个方案
        {meta.truncated && <span>已达搜索上限</span>}
      </div>
      <div className="plan-strip-scroll">
        {plans.map((plan) => {
          const { early, late, free } = timeSummary([...plan.items, ...occupied]);
          return (
            <Button
              key={plan.index}
              variant="ghost"
              className="plan-option"
              title={preferenceMeta(plan, first, rules, catalogs) || undefined}
              aria-pressed={selected === plan.index}
              onClick={() => {
                state.schedule.selectedPlanIndex = plan.index;
              }}
            >
              <span className="plan-option-top">
                <strong>方案 {plan.index + 1}</strong>
                {selected === plan.index && <Check />}
              </span>
              <span className="plan-option-stats">
                早八 {early} · 晚课 {late} · 空 {free.length} 天
              </span>
            </Button>
          );
        })}
        {more && (
          <Button
            size="sm"
            variant="outline"
            className="plan-more"
            disabled={busy}
            onClick={() => app.schedule.loadMorePlans().catch(app.showError)}
          >
            更多 · {plans.length}/{meta.totalFamilies}
          </Button>
        )}
      </div>
    </aside>
  );
}

function Difference({
  item,
  old,
  onInspect,
}: {
  item: View<PlanItem>;
  old: View<PlanItem> | undefined;
  onInspect: (item: View<PlanItem>) => void;
}) {
  const changes = [];
  if (old) {
    const before = meetingTimes(old);
    const after = meetingTimes(item);
    if (before !== after) changes.push(before + " → " + after);
    if (old.teacherName !== item.teacherName) {
      changes.push((old.teacherName || "教师待定") + " → " + (item.teacherName || "教师待定"));
    }
    if (!changes.length) {
      changes.push(
        old.sksj !== item.sksj ? old.sksj + " → " + item.sksj : old.classLabel + " → " + item.classLabel,
      );
    }
  } else {
    changes.push("新增 " + meetingTimes(item));
  }
  return (
    <Button variant="ghost" className="changed-course" onClick={() => onInspect(item)}>
      <CourseDot hue={item.hue} />
      <span>{item.courseName}</span>
      <span>{changes.join(" · ")}</span>
      <ChevronRight className="size-3.5" />
    </Button>
  );
}

function PlanPreview({
  plan,
  first,
  courses,
  occupied,
  week,
  rules,
  catalogs,
  plans,
}: {
  plans: View<Plan[]>;
  plan: View<Plan>;
  first: View<Plan>;
  courses: View<PlanItem[]>;
  occupied: View<PlanItem[]>;
  week: number | null;
  rules: View<Rule[]>;
  catalogs: View<Catalogs>;
}) {
  const [inspected, setInspected] = useState<View<PlanItem> | null>(null);
  const [comparing, setComparing] = useState(false);
  const changed = new Set<string>();
  const removed = [];
  if (plan.index !== first.index) {
    for (const item of first.items) {
      const next = plan.items.find((other) => item.courseKey === other.courseKey);
      if (!next) removed.push(item.courseName);
      else if (item.classNo !== next.classNo || item.jxbId !== next.jxbId) changed.add(item.courseKey);
    }
    for (const item of plan.items) {
      if (!first.items.some((other) => other.courseKey === item.courseKey)) changed.add(item.courseKey);
    }
  }
  const all = [...courses, ...occupied];
  const flexible = all.filter((item) => !item.slots.length);
  const changeCount = changed.size + removed.length;
  return (
    <div className="plan-preview">
      <div className="plan-summary">
        <span>
          {plan.metrics.courseCount} 门 · {plan.metrics.credits} 学分
        </span>
        {occupied.length > 0 && <span>另有 {occupied.length} 门已占用</span>}
        {changeCount > 0 && (
          <Popover open={comparing} onOpenChange={setComparing}>
            <PopoverTrigger render={<Button variant="ghost" size="xs" />}>
              与方案 1 相比 · {changeCount} 门变化
              <ChevronRight />
            </PopoverTrigger>
            <PopoverPopup align="start" className="max-w-[min(448px,90vw)]">
              <PopoverTitle>与方案 1 的差异</PopoverTitle>
              <div className="plan-changes">
                {courses
                  .filter((item) => changed.has(item.courseKey))
                  .map((item) => (
                    <Difference
                      key={item.courseKey}
                      item={item}
                      old={first.items.find((other) => other.courseKey === item.courseKey)}
                      onInspect={(entry) => {
                        setComparing(false);
                        setInspected(entry);
                      }}
                    />
                  ))}
                {removed.length > 0 && <span>未排入 {removed.join("、")}</span>}
              </div>
            </PopoverPopup>
          </Popover>
        )}
        {plan.preferences?.length > 0 && (
          <PreferenceComparison plan={plan} plans={plans} catalogs={catalogs} rules={rules} />
        )}
      </div>
      <PlanNotes plan={plan} />
      <div className={cx("plan-stage", week === null && "is-list")}>
        {week === null ? (
          <PlanCourses plan={plan} items={all} changed={changed} />
        ) : (
          <>
            <div className="plan-calendar">
              <SlotGrid items={all} week={week} onInspect={setInspected} changed={changed} />
            </div>
            {flexible.length > 0 && (
              <div className="plan-difference">
                <span>无固定时段</span>
                {flexible.map((item) => (
                  <Button
                    key={item.courseKey}
                    variant="secondary"
                    size="xs"
                    onClick={() => setInspected(item)}
                  >
                    {item.courseName}
                  </Button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {inspected && <CourseDetails plan={plan} item={inspected} onClose={() => setInspected(null)} />}
    </div>
  );
}

export function PlansTab({ busy }: { busy: boolean }) {
  const snap = useSnapshot(state);
  const { schedule } = snap;
  const { plans, planMeta: meta, selectedPlanIndex, candidates, catalogs } = schedule;
  const [week, setWeek] = useState(0);
  const [list, setList] = useState(false);
  if (!meta || !plans.length) return <EmptyPlans schedule={schedule} busy={busy} />;

  const plan = plans[selectedPlanIndex];
  const fixed = new Set(
    meta.rules.rules
      .filter((rule) => rule.type === "include_selected" && rule.enabled)
      .flatMap((rule) => rule.params.statuses),
  );
  const fixedEntries = snap.timetable.entries.filter(
    (entry) => fixed.has(entryStatus(entry)) && !candidates.some((course) => course.kchId === entry.kchId),
  );
  const fixedKey = (entry: (typeof fixedEntries)[number]) => "fixed-" + (entry.kchId || entry.name);
  const hues = courseHues([...candidates.map((course) => course.key), ...fixedEntries.map(fixedKey)]);
  const courses = plan.items.map((item) => ({ ...item, hue: hues.get(item.courseKey) }));
  const occupied = fixedEntries.map((entry) => ({
    ...entry,
    hue: hues.get(fixedKey(entry)),
    fixed: true,
    isCurrent: true,
    credits: entry.creditValue,
    currentStatus: entryStatus(entry),
    courseKey: "fixed-" + (entry.jxbId || entry.kchId),
    courseName: entry.name,
    classLabel: entry.classNo,
  }));

  return (
    <div className="plans-tab">
      <PlanStrip
        plans={plans}
        selected={plan.index}
        meta={meta}
        occupied={occupied}
        busy={busy}
        rules={meta.rules.rules}
        catalogs={catalogs}
      />
      <section className="plan-view">
        <header className="plan-heading">
          <div className="plan-title">
            <h2>方案 {plan.index + 1}</h2>
          </div>
          <div className="schedule-actions">
            {!list && <WeekSelect week={week} max={catalogs.maxWeek} onChange={setWeek} />}
            <Button size="sm" variant="outline" onClick={() => setList(!list)}>
              {list ? (
                <>
                  <CalendarDays />
                  周课表
                </>
              ) : (
                <>
                  <List />
                  课程清单
                </>
              )}
            </Button>
          </div>
        </header>
        <PlanPreview
          key={meta.planId + ":" + plan.index + ":" + list}
          plan={plan}
          first={plans[0]}
          plans={plans}
          courses={courses}
          occupied={occupied}
          week={list ? null : week}
          rules={meta.rules.rules}
          catalogs={catalogs}
        />
      </section>
    </div>
  );
}
