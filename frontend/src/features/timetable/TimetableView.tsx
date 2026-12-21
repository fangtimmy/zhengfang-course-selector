import { useMemo, useState, type ReactNode } from "react";
import { useSnapshot } from "valtio";
import { ChartColumn, Download, RefreshCw, SlidersHorizontal, Wrench } from "lucide-react";
import type { Course, QueryResult } from "../../../../server/client/course-query";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import { WeekCourse } from "../../components/WeekCourse";
import { WeekGrid } from "../../components/WeekGrid";
import { WeekSelect } from "../../components/WeekSelect";
import { Button } from "../../components/ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuCheckboxItem } from "../../components/ui/menu";
import { Popover, PopoverTrigger, PopoverPopup, PopoverTitle } from "../../components/ui/popover";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../../components/ui/select";
import { formatWeekRanges } from "../../shared/utils";
import { weekdayNames } from "../../shared/constants";
import type { Form } from "../query/query";
import { CourseDetail, CourseList, courseColumns } from "./CourseList";
import { gridData } from "./grid";
import { TimetableExportDialog } from "./TimetableExportDialog";

const displayFields = [
  ["courseName", "课程名"],
  ["location", "地点"],
  ["teacher", "教师"],
  ["weeks", "周次"],
  ["credit", "学分"],
  ["time", "时间"],
] as const;

function Statistics({
  courses,
  data,
  week,
  count,
}: {
  courses: Course[];
  data: QueryResult;
  week: number;
  count?: number;
}) {
  const credits = new Map<number, number>();
  const statuses = new Map<string, number>();
  let total = 0;
  let unscheduled = 0;
  for (const course of courses) {
    if (course.credits != null) {
      total += course.credits;
      credits.set(course.credits, (credits.get(course.credits) ?? 0) + 1);
    }
    if (!course.meetings.length) unscheduled++;
    const status = course.status.label;
    if (status) statuses.set(status, (statuses.get(status) ?? 0) + 1);
  }
  const unit = courses.some((course) => course.credits == null) ? "已知学分" : "学分";
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className="timetable-stats" />}>
        <ChartColumn aria-hidden="true" />
        <span className="sr-only">课程统计</span>
        {courses.length} 门
        {credits.size > 0 && (
          <span>
            · {Number(total.toFixed(2))}
            {data.summary.maxCredit != null && "/" + data.summary.maxCredit} {unit}
          </span>
        )}
      </PopoverTrigger>
      <PopoverPopup align="end" className="w-56 text-sm">
        <PopoverTitle>课程统计</PopoverTitle>
        {data.summary.className && <p>{data.summary.className}</p>}
        <dl className="mt-2 grid grid-cols-[1fr_auto] gap-y-1 tabular-nums">
          <dt>全部课程</dt>
          <dd>{courses.length} 门</dd>
          {week > 0 && (
            <>
              <dt>第 {week} 周</dt>
              <dd>{count ?? 0} 门</dd>
            </>
          )}
          {unscheduled > 0 && (
            <>
              <dt>未提供排课时间</dt>
              <dd>{unscheduled} 门</dd>
            </>
          )}
        </dl>
        {[...statuses].map(([label, number]) => (
          <div key={label} className="flex justify-between mt-1">
            <span>{label}</span>
            {number} 门
          </div>
        ))}
        {credits.size > 0 && <div className="mt-2 border-t pt-2 text-xs text-muted-foreground">学分分布</div>}
        {[...credits]
          .sort(([a], [b]) => b - a)
          .map(([credit, number]) => (
            <div key={credit} className="flex justify-between mt-1">
              <span>{credit} 学分</span>
              {number} 门
            </div>
          ))}
      </PopoverPopup>
    </Popover>
  );
}

export function TimetableView({
  data,
  form,
  courses,
  filters,
  refresh,
  children,
}: {
  data: QueryResult | null;
  courses: Course[];
  form: Form;
  filters: ReactNode;
  refresh: () => void;
  children: ReactNode;
}) {
  const app = useAppContext();
  const display = useSnapshot(state.timetableDisplay);
  const snap = useSnapshot(form);
  const [detailId, setDetailId] = useState("");
  const [exporting, setExporting] = useState(false);
  const [day, setDay] = useState(new Date().getDay() || 7);
  const { items, weeks, periods, weekCounts } = useMemo(() => gridData(courses), [courses]);
  const columns = useMemo(() => courseColumns(courses), [courses]);
  const grid = items.length > 0 && !snap.list;
  const week = snap.week <= weeks ? snap.week : 0;
  const detail = courses.find((course) => course.id === detailId);

  function inspect(course: Course) {
    const entry =
      data?.capabilities.enrollment &&
      state.timetable.entries.find(
        (item) => (item.doJxbId || item.jxbId) === course.id && item.kchId === course.courseCode,
      );
    if (entry) app.timetable.showCourseDetail(entry);
    else setDetailId(course.id);
  }

  return (
    <div id="tab-timetable" className="flex flex-col flex-1 min-h-0">
      <div className="timetable-toolbar" data-source={data?.source} data-grid={grid || undefined}>
        <div className="timetable-filters">
          {filters}
          {data && (
            <div className="timetable-actions">
              <Menu>
                <MenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={grid ? !courses.length : columns.length < 2}
                    />
                  }
                >
                  <SlidersHorizontal />
                  显示
                </MenuTrigger>
                <MenuPopup>
                  {grid
                    ? displayFields.map(([field, label]) => (
                        <MenuCheckboxItem
                          key={field}
                          variant="switch"
                          checked={display[field]}
                          onCheckedChange={(value) => {
                            state.timetableDisplay[field] = value;
                          }}
                        >
                          {label}
                        </MenuCheckboxItem>
                      ))
                    : columns.slice(1).map(({ label }) => (
                        <MenuCheckboxItem
                          key={label}
                          variant="switch"
                          checked={!snap.hiddenColumns.includes(label)}
                          onCheckedChange={(visible) => {
                            form.hiddenColumns = visible
                              ? form.hiddenColumns.filter((item) => item !== label)
                              : [...form.hiddenColumns, label];
                          }}
                        >
                          {label}
                        </MenuCheckboxItem>
                      ))}
                </MenuPopup>
              </Menu>
              <Menu>
                <MenuTrigger render={<Button variant="ghost" size="sm" loading={snap.loading} />}>
                  <Wrench />
                  操作
                </MenuTrigger>
                <MenuPopup>
                  <MenuItem onClick={refresh}>
                    <RefreshCw />
                    刷新课表
                  </MenuItem>
                  <MenuItem disabled={!courses.length} onClick={() => setExporting(true)}>
                    <Download />
                    导出课表
                  </MenuItem>
                </MenuPopup>
              </Menu>
            </div>
          )}
          {snap.error && (
            <Button variant="ghost" size="sm" onClick={refresh}>
              <RefreshCw />
              重试
            </Button>
          )}
        </div>
        {grid && (
          <div className="timetable-weeks">
            <WeekSelect
              week={week}
              max={weeks}
              counts={weekCounts}
              allWeeksLabel="全周"
              onChange={(value) => {
                form.week = value;
              }}
            />
            <Select
              value={day}
              onValueChange={(value) => {
                if (value) setDay(value);
              }}
            >
              <SelectTrigger size="sm" variant="ghost" className="timetable-day" aria-label="星期">
                <SelectValue>{(value) => weekdayNames[value - 1]}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {weekdayNames.map((name, i) => (
                  <SelectItem key={name} value={i + 1}>
                    {name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        )}
        {data && (
          <div className="timetable-summary">
            {items.length > 0 && (
              <div role="group" aria-label="课表视图" className="timetable-switch">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={grid}
                  onClick={() => {
                    form.list = false;
                  }}
                >
                  课表
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-pressed={!grid}
                  onClick={() => {
                    form.list = true;
                  }}
                >
                  清单
                </Button>
              </div>
            )}
            <Statistics
              courses={courses}
              data={data}
              week={grid ? week : 0}
              count={weekCounts[week - 1]?.count}
            />
          </div>
        )}
      </div>
      {children}
      {data &&
        (grid ? (
          <div className="timetable-wrap">
            <WeekGrid
              items={items}
              periods={periods}
              merge
              week={week}
              mobileDay={day}
              renderCell={({ meetings }) => (
                <div className="week-block">
                  {meetings.map(({ item, weeks: activeWeeks }, index) => {
                    const { course, location, teacher } = item;
                    const pending = course.status.domain === "enrollment" && course.status.label === "待筛选";
                    return (
                      <WeekCourse
                        key={course.id + ":" + index}
                        hue={item.hue}
                        name={display.courseName ? course.name : undefined}
                        ariaLabel={course.name + " " + formatWeekRanges(activeWeeks) + " " + location}
                        title={[course.name, location, teacher, course.timeText].filter(Boolean).join(" · ")}
                        onInspect={() => inspect(course)}
                        details={[
                          display.location && location,
                          display.weeks && !week && formatWeekRanges(activeWeeks),
                          display.teacher && teacher,
                          display.credit && course.credits != null && course.credits + " 学分",
                          display.time && course.timeText,
                          pending && course.status.label,
                        ]}
                      />
                    );
                  })}
                </div>
              )}
            />
          </div>
        ) : (
          <CourseList
            courses={courses}
            data={data}
            columns={columns.filter(({ label }) => !snap.hiddenColumns.includes(label))}
            inspect={inspect}
          />
        ))}
      {detail && <CourseDetail detail={detail} close={() => setDetailId("")} />}
      {exporting && data && (
        <TimetableExportDialog
          source={data.source}
          form={form}
          courses={courses}
          onClose={() => setExporting(false)}
        />
      )}
    </div>
  );
}
