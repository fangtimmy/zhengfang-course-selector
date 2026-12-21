import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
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
import { Dialog, DialogTrigger, DialogPopup, DialogTitle } from "../../components/ui/dialog";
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

const TimetableStatistics = lazy(() => import("./TimetableStatistics"));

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
  const knownCredits = courses.filter((course) => course.credits != null);
  const credits = knownCredits.reduce((sum, course) => sum + (course.credits ?? 0), 0);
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
            <Dialog>
              <DialogTrigger
                render={
                  <Button variant="ghost" size="sm" className="timetable-stats" disabled={!courses.length} />
                }
              >
                <ChartColumn aria-hidden="true" />
                <span className="sr-only">课程统计</span>
                {courses.length} 门
                {knownCredits.length > 0 && (
                  <span>
                    · {Number(credits.toFixed(2))}
                    {data.summary.maxCredit != null && "/" + data.summary.maxCredit}{" "}
                    {knownCredits.length === courses.length ? "学分" : "已知学分"}
                  </span>
                )}
              </DialogTrigger>
              <DialogPopup
                className={items.length ? "max-w-[58rem]" : "max-w-md"}
                closeProps={{ "aria-label": "关闭" }}
              >
                <Suspense fallback={<DialogTitle className="p-6 text-sm">正在加载课程统计…</DialogTitle>}>
                  <TimetableStatistics
                    courses={courses}
                    summary={{
                      ...data.summary,
                      credits: knownCredits.length === courses.length ? credits : null,
                    }}
                    weeks={weekCounts}
                    week={grid ? week : 0}
                  />
                </Suspense>
              </DialogPopup>
            </Dialog>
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
