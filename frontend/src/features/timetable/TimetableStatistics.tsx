import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import type { Course, QueryResult } from "../../../../server/client/course-query";
import { DialogDescription, DialogHeader, DialogPanel, DialogTitle } from "../../components/ui/dialog";
import { Button } from "../../components/ui/button";
import { weekdayNames } from "../../shared/constants";
import type { WeekCount } from "./grid";
import "./statistics.css";

type StatisticsProps = {
  courses: Course[];
  summary: QueryResult["summary"];
  weeks: WeekCount[];
  week: number;
};

function CreditDistribution({ courses }: { courses: Course[] }) {
  const counts = new Map<number, number>();
  let unknown = 0;
  for (const { credits } of courses) {
    if (credits == null) unknown++;
    else counts.set(credits, (counts.get(credits) ?? 0) + 1);
  }
  const rows = [...counts]
    .sort(([a], [b]) => b - a)
    .map(([credit, count]) => ({ credit: credit + " 学分", count }));
  if (unknown) rows.push({ credit: "学分未知", count: unknown });
  return (
    <section>
      <h3>
        学分分布 <small>门</small>
      </h3>
      {!counts.size ? (
        <p className="stats-note">当前课程缺少学分信息</p>
      ) : (
        <ResponsiveContainer width="100%" height={Math.max(100, rows.length * 29)}>
          <BarChart
            layout="vertical"
            data={rows}
            margin={{ top: 0, bottom: 0, left: 0, right: 30 }}
            accessibilityLayer={false}
          >
            <XAxis type="number" hide domain={[0, "dataMax"]} />
            <YAxis
              type="category"
              dataKey="credit"
              width={68}
              tickLine={false}
              axisLine={false}
              tick={{ fill: "var(--foreground)", fontSize: 12 }}
              interval={0}
            />
            <Bar
              dataKey="count"
              fill="var(--stats-credit)"
              radius={[0, 3, 3, 0]}
              maxBarSize={14}
              isAnimationActive={false}
            >
              <LabelList dataKey="count" position="right" offset={8} fill="var(--foreground)" fontSize={12} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
      <ul className="sr-only">
        {rows.map((row) => (
          <li key={row.credit}>
            {row.credit}，{row.count} 门
          </li>
        ))}
      </ul>
    </section>
  );
}

type Grouping = "course" | "day";
type Metric = "courses" | "hours";

function breakdown(courses: Course[], weeks: WeekCount[], grouping: Grouping, metric: Metric) {
  if (grouping === "day") {
    return weekdayNames.map((name, index) => ({
      name,
      values: weeks.map((row) => (metric === "hours" ? row.days[index] : row.dayCourses[index].size)),
    }));
  }
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const course of courses) {
    if (names.has(course.name)) duplicates.add(course.name);
    names.add(course.name);
  }
  return courses.flatMap((course) => {
    const values = weeks.map((row) =>
      metric === "hours" ? (row.courseHours.get(course.id) ?? 0) : Number(row.courseHours.has(course.id)),
    );
    if (!values.some(Boolean)) return [];
    const section = duplicates.has(course.name) && (course.section || course.courseCode);
    return [{ name: section ? course.name + " · " + section : course.name, values }];
  });
}

function seriesColor(index: number) {
  const hue = (246 + index * 137.508) % 360;
  const lightness = index % 2 ? 72 : 82;
  return (
    "light-dark(oklch(" +
    (lightness - 18) +
    "% 0.14 " +
    hue +
    "), oklch(" +
    lightness +
    "% 0.125 " +
    hue +
    "))"
  );
}

function Workload({ courses, weeks, week }: Pick<StatisticsProps, "courses" | "weeks" | "week">) {
  const [metric, setMetric] = useState<Metric>("hours");
  const [grouping, setGrouping] = useState<Grouping>("course");
  const [selected, setSelected] = useState(week || weeks.find((row) => row.count)?.week || 1);
  const [highlight, setHighlight] = useState<number | null>(null);
  const active = weeks[selected - 1] ?? weeks[0];
  const dailyCounts = metric === "courses" && grouping === "day";
  const series = useMemo(
    () => breakdown(courses, weeks, grouping, metric),
    [courses, weeks, grouping, metric],
  );
  const rows = useMemo(
    () =>
      weeks.map((row, i) => {
        const parts = series.map((item) => item.values[i]);
        return {
          week: row.week,
          count: row.count,
          hours: row.hours,
          parts,
          total: parts.reduce((sum, value) => sum + value, 0),
        };
      }),
    [weeks, series],
  );
  const peak = Math.max(...rows.map((row) => row.total));
  const step = Math.max(1, Math.ceil(peak / 5));
  const ticks = Array.from({ length: 6 }, (_, i) => i * step);
  const ceiling = step * 5;
  return (
    <section className="stats-timeline">
      <div className="stats-heading">
        <h3>
          {metric === "courses" ? "每周课程数" : "每周课时"}
          <small>{dailyCounts ? "门次" : metric === "courses" ? "门" : "节"}</small>
        </h3>
        <div className="stats-switches">
          <div className="timetable-switch" role="group" aria-label="统计指标">
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={metric === "courses"}
              onClick={() => setMetric("courses")}
            >
              课程数
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={metric === "hours"}
              onClick={() => setMetric("hours")}
            >
              课时
            </Button>
          </div>
          <div className="timetable-switch" role="group" aria-label="堆积分类">
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={grouping === "course"}
              onClick={() => setGrouping("course")}
            >
              按课程
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={grouping === "day"}
              onClick={() => setGrouping("day")}
            >
              按星期
            </Button>
          </div>
        </div>
      </div>
      <div className="stats-workload">
        <div className="stats-scroll">
          <div className="stats-weeks" style={{ minWidth: weeks.length * 17 + 30 }}>
            <div className="stats-chart" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={rows}
                  margin={{ top: 20, right: 0, bottom: 0, left: 0 }}
                  barCategoryGap="15%"
                  accessibilityLayer={false}
                >
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis hide dataKey="week" />
                  <YAxis
                    width={30}
                    axisLine={false}
                    tickLine={false}
                    ticks={ticks}
                    interval={0}
                    domain={[0, ceiling]}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  />
                  {series.map((item, index) => (
                    <Bar
                      key={metric + grouping + index}
                      dataKey={"parts[" + index + "]"}
                      name={item.name}
                      stackId={metric}
                      fill={seriesColor(index)}
                      fillOpacity={highlight == null || highlight === index ? 1 : 0.18}
                      maxBarSize={42}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="stats-axes" aria-hidden="true">
              <span>周次</span>
              <span>{metric === "hours" ? "门数" : "课时"}</span>
            </div>
            <div className="stats-picker" role="group" aria-label="选择周次查看课程统计">
              {rows.map((row) => (
                <button
                  type="button"
                  key={row.week}
                  aria-pressed={row.week === active.week}
                  aria-label={
                    "第 " +
                    row.week +
                    " 周，" +
                    (dailyCounts ? row.total + " 门次，" : "") +
                    row.count +
                    " 门，" +
                    row.hours +
                    " 节"
                  }
                  onClick={() => setSelected(row.week)}
                  onFocus={() => setSelected(row.week)}
                >
                  <span className="stats-height">
                    <span style={{ bottom: (row.total / ceiling) * 100 + "%" }}>{row.total}</span>
                  </span>
                  <span className="stats-week-number">{row.week}</span>
                  <span>{metric === "hours" ? row.count : row.hours}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="stats-breakdown">
          <h3 aria-live="polite">
            第 {active.week} 周{" "}
            <small>
              {dailyCounts && rows[active.week - 1].total + " 门次 · "}
              {active.count} 门 · {active.hours} 节
            </small>
          </h3>
          <ul className="stats-legend" data-grouping={grouping} onMouseLeave={() => setHighlight(null)}>
            {series.map(({ name, values }, index) => {
              if (grouping === "course" && !values[active.week - 1]) return null;
              return (
                <li key={grouping + index} onMouseEnter={() => setHighlight(index)}>
                  <i aria-hidden="true" style={{ background: seriesColor(index) }} />
                  <span title={name}>{name}</span>
                  <span>
                    {values[active.week - 1]} {metric === "hours" ? "节" : "门"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}

export default function TimetableStatistics({ courses, week, weeks, summary }: StatisticsProps) {
  const hours = weeks.reduce((total, row) => total + row.hours, 0);
  const statuses = new Map<string, number>();
  let unscheduled = 0;
  for (const course of courses) {
    if (!course.meetings.length) unscheduled++;
    const label = course.status.label;
    if (label) statuses.set(label, (statuses.get(label) ?? 0) + 1);
  }
  return (
    <>
      <DialogHeader className="pr-12">
        <DialogTitle className="text-lg">课程统计</DialogTitle>
        <DialogDescription className="stats-summary">
          {summary.className && <span>{summary.className}</span>}
          <span>{courses.length} 门课程</span>
          {summary.credits != null && <span>{Number(summary.credits.toFixed(2))} 学分</span>}
          {hours > 0 && <span>共 {hours} 节</span>}
          {[...statuses].map(([label, count]) => (
            <span key={label}>
              {label} {count} 门
            </span>
          ))}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel className="stats-panel" plain>
        {hours > 0 && <Workload courses={courses} weeks={weeks} week={week} />}
        <CreditDistribution courses={courses} />
        {unscheduled > 0 && (
          <p className="stats-note">{unscheduled} 门课程缺少排课时间，周次和课时统计仅包含已排课的课程。</p>
        )}
      </DialogPanel>
    </>
  );
}
