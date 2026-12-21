import type { AppState } from "../../app/types";
import type { Course, QueryResult } from "../../../../server/client/course-query";
import type { Slot } from "../../../../server/client/parse";
import type { Form } from "../query/query";
import { Dialog, DialogHeader, DialogTitle, DialogPopup, DialogPanel } from "../../components/ui/dialog";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import { WeekCourse, courseHues } from "../../components/WeekCourse";
import { WeekGrid, type Meeting } from "../../components/WeekGrid";
import { maxJieci, maxWeek, weekdayNames, DETAIL_HEIGHT_KEY } from "../../shared/constants";
import { formatWeekRanges, clamp } from "../../shared/utils";
import { cx } from "../../shared/utils";
import { Button } from "../../components/ui/button";
import { WeekSelect } from "../../components/WeekSelect";
import { Badge } from "../../components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../components/ui/table";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuCheckboxItem } from "../../components/ui/menu";
import { Popover, PopoverTrigger, PopoverPopup, PopoverTitle } from "../../components/ui/popover";
import { CalendarX, CircleMinus, Download, Ellipsis, Eye, SlidersHorizontal } from "lucide-react";
import { TimetableExportDialog } from "./TimetableExportDialog";

type ColoredEntry = {
  id: string;
  name: string;
  teacherName: string;
  location: string;
  creditText: string;
  sksj: string;
  slots: Slot[];
  hue?: number;
};

type Cell = { day: number; jieci: number };
function gridData(courses: Course[]) {
  const hues = courseHues(courses.map((course) => course.courseCode || course.name));
  const items: ColoredEntry[] = [];
  const counts = new Map<number, Set<string>>();
  let periods = maxJieci;
  let weeks = maxWeek;
  for (const course of courses) {
    for (const meeting of course.meetings) {
      const slots: Slot[] = [];
      for (const week of meeting.weeks) {
        weeks = Math.max(weeks, week);
        const ids = counts.get(week) ?? new Set<string>();
        ids.add(course.id);
        counts.set(week, ids);
        for (const period of meeting.periods) {
          periods = Math.max(periods, period);
          slots.push([week, meeting.weekday, period]);
        }
      }
      items.push({
        id: course.id,
        name: course.name,
        slots,
        sksj: course.timeText,
        creditText: course.credits?.toFixed(1) ?? "",
        teacherName: meeting.teacher,
        location: meeting.location,
        hue: hues.get(course.courseCode || course.name),
      });
    }
  }
  const weekCounts = Array.from({ length: weeks }, (_, i) => ({
    week: i + 1,
    count: counts.get(i + 1)?.size ?? 0,
  }));
  return { items, periods, weeks, weekCounts };
}

function TimetableDetail({
  courses,
  cell,
  grid,
  data,
}: {
  courses: Course[];
  cell: Cell | null;
  grid: boolean;
  data: QueryResult;
}) {
  const app = useAppContext();
  const { enrolling, timetable } = useSnapshot(state);
  const [detailId, setDetailId] = useState("");
  const [sort, setSort] = useState({ field: "", direction: 1 });
  const detail = courses.find((course) => course.id === detailId);
  const rows = courses.flatMap((course) => {
    if (!cell) return [{ course, weeks: "" }];
    const weeks = course.meetings
      .filter((m) => m.weekday === cell.day && m.periods.includes(cell.jieci))
      .flatMap((meeting) => meeting.weeks);
    return weeks.length ? [{ course, weeks: formatWeekRanges(weeks) }] : [];
  });
  const columns: { label: string; get: (course: Course) => string }[] = [
    { label: "名称", get: (c) => c.name },
    { label: "课程类型", get: (c) => c.courseType },
    { label: "学分", get: (c) => c.credits?.toFixed(1) ?? "" },
    { label: "教师", get: (c) => c.teachers.join("、") },
    { label: "时间", get: (c) => c.timeText },
    { label: "地点", get: (c) => c.location },
    ...["学期", "成绩", "绩点", "教材", "出版社", "版次"].map((label) => ({
      label,
      get: (c: Course) => c.details[label],
    })),
    { label: "状态", get: (c) => c.status.label },
  ];
  const visible = columns.filter(({ label, get }) => label === "名称" || courses.some(get));
  const column = visible.find(({ label }) => label === sort.field);
  if (column) {
    const collator = new Intl.Collator("zh-CN", { numeric: true });
    rows.sort(
      (a, b) => sort.direction * collator.compare(column.get(a.course) || "", column.get(b.course) || ""),
    );
  }
  function inspect(course: Course) {
    const entry =
      data.capabilities.enrollment &&
      timetable.entries.find((e) => (e.doJxbId || e.jxbId) === course.id && e.kchId === course.courseCode);
    if (entry) app.timetable.showCourseDetail(entry);
    else setDetailId(course.id);
  }
  const detailFields: Record<string, string | null | undefined> = detail
    ? {
        课程号: detail.courseCode,
        教学班: detail.section,
        课程类型: detail.courseType,
        学分: detail.credits?.toFixed(1),
        教师: detail.teachers.join("、"),
        时间: detail.timeText,
        地点: detail.location,
        状态: detail.status.label,
        ...detail.details,
      }
    : {};
  return (
    <div id="timetable-detail" className={cx("detail-panel", !grid && "detail-full")}>
      {!rows.length ? (
        <div
          role="status"
          className="h-full flex items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <CalendarX className="size-4" />
          {cell ? "该节次没有课程" : "当前条件下暂无课程"}
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {visible.map(({ label }) => (
                <TableHead
                  key={label}
                  aria-sort={
                    sort.field === label ? (sort.direction === 1 ? "ascending" : "descending") : undefined
                  }
                >
                  <button
                    className="cursor-pointer hover:text-foreground"
                    onClick={() =>
                      setSort({ field: label, direction: sort.field === label ? -sort.direction : 1 })
                    }
                  >
                    {label}
                    {sort.field === label && (sort.direction === 1 ? " ↑" : " ↓")}
                  </button>
                </TableHead>
              ))}
              {cell && <TableHead>周次</TableHead>}
              <TableHead className="w-9 p-0">
                <span className="sr-only">操作</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ course, weeks }) => {
              const withdraw = course.actions.find((action) => action.type === "withdraw");
              return (
                <TableRow key={course.id}>
                  {visible.map(({ label, get }) => (
                    <TableCell key={label} className="whitespace-normal leading-snug">
                      {label === "名称" ? (
                        <button
                          type="button"
                          className="text-left cursor-pointer hover:underline min-w-28"
                          onClick={() => inspect(course)}
                        >
                          <span className="font-medium">{course.name}</span>
                          {course.details.重修 === "是" && (
                            <Badge variant="destructive" size="sm" className="ml-1">
                              重修
                            </Badge>
                          )}
                          <span className="block text-xs text-muted-foreground">
                            {[course.courseCode, course.section].filter(Boolean).join(" / ")}
                          </span>
                        </button>
                      ) : label === "状态" ? (
                        <div className="flex flex-col items-start gap-0.5">
                          {course.details.选课方式 && (
                            <Badge
                              variant={course.details.选课方式 === "自选上" ? "success" : "warning"}
                              size="sm"
                            >
                              {course.details.选课方式}
                            </Badge>
                          )}
                          <Badge
                            size="sm"
                            variant={course.status.label === "待筛选" ? "warning" : "secondary"}
                          >
                            {course.status.label}
                          </Badge>
                        </div>
                      ) : label === "时间" && !course.meetings.length ? (
                        <span className="text-muted-foreground">{get(course) || "未提供时间"}</span>
                      ) : (
                        <>
                          {get(course) || "—"}
                          {label === "教师" && (
                            <span className="block text-muted-foreground text-xs">
                              {course.details.教师职称}
                            </span>
                          )}
                        </>
                      )}
                    </TableCell>
                  ))}
                  {cell && <TableCell>{weeks}</TableCell>}
                  <TableCell className="w-9 p-0 text-center">
                    <Menu>
                      <MenuTrigger
                        render={<Button aria-label={course.name + "操作"} variant="ghost" size="icon-xs" />}
                      >
                        <Ellipsis />
                      </MenuTrigger>
                      <MenuPopup>
                        <MenuItem onClick={() => inspect(course)}>
                          <Eye />
                          详细信息
                        </MenuItem>
                        {withdraw && (
                          <MenuItem
                            disabled={enrolling || timetable.stale || data.stale}
                            onClick={() => app.timetable.withdrawSelectedEntry(withdraw).catch(app.showError)}
                          >
                            <CircleMinus />
                            退课
                          </MenuItem>
                        )}
                      </MenuPopup>
                    </Menu>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetailId("");
        }}
      >
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle className="pr-7 text-base">{detail?.name}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {Object.entries(detailFields).map(
                ([key, value]) =>
                  value && (
                    <div key={key} className="contents">
                      <dt className="text-muted-foreground">{key}</dt>
                      <dd className="break-words">{value}</dd>
                    </div>
                  ),
              )}
            </dl>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </div>
  );
}

function cellItemKey(entry: ColoredEntry, display: AppState["timetableDisplay"]) {
  const parts = [entry.id, entry.name];
  if (display.location) parts.push(entry.location || "");
  if (display.teacher) parts.push(entry.teacherName || "");
  if (display.credit) parts.push(entry.creditText || "");
  if (display.time) parts.push(entry.sksj);
  return parts.join("|");
}

function TimetableCell({
  day,
  period,
  span,
  meetings,
  otherWeek,
  cell,
  onSelect,
}: {
  cell: Cell | null;
  onSelect: (cell: Cell | null) => void;
  day: number;
  period: number;
  span: number;
  meetings: Meeting<ColoredEntry>[];
  otherWeek: boolean;
}) {
  const display = useSnapshot(state.timetableDisplay);
  const courses = new Map<string, Meeting<ColoredEntry>>();
  for (const meeting of meetings) {
    const key = cellItemKey(meeting.item, display);
    const previous = courses.get(key);
    if (previous) previous.weeks.push(...meeting.weeks);
    else courses.set(key, { item: meeting.item, weeks: [...meeting.weeks] });
  }
  const items = [...courses];
  const names = items.map(([, { item }]) => item.name).join("、");
  const title = meetings
    .map(({ item }) => [item.name, item.location, item.teacherName, item.sksj].filter(Boolean).join(" · "))
    .join("\n");
  return (
    <div className="timetable-cell">
      <div className={cx("week-block", otherWeek && "timetable-cell-dim")}>
        {(otherWeek ? items.slice(0, 2) : items).map(([key, { item, weeks }]) => (
          <WeekCourse
            key={key}
            hue={item.hue}
            name={display.courseName ? item.name : undefined}
            details={[
              display.location && item.location,
              display.credit && item.creditText,
              display.teacher && item.teacherName,
              display.weeks && formatWeekRanges(weeks),
              display.time && item.sksj,
            ]}
          />
        ))}
      </div>
      <div className="timetable-periods" title={title}>
        {Array.from({ length: span }, (_, offset) => {
          const jieci = period + offset;
          const active = cell?.day === day && cell.jieci === jieci;
          return (
            <button
              key={jieci}
              type="button"
              className="timetable-cell-button"
              aria-label={weekdayNames[day - 1] + "第" + jieci + "节 " + names}
              aria-pressed={active}
              onClick={() => {
                onSelect(active ? null : { day, jieci });
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

export function TimetableView({
  data,
  courses,
  form,
  toolbar,
  notice,
}: {
  data: QueryResult;
  courses: Course[];
  form: Form;
  toolbar: ReactNode;
  notice: ReactNode;
}) {
  const snap = useSnapshot(state);
  const [cell, setCell] = useState<Cell | null>(null);
  const [exporting, setExporting] = useState(false);
  const { week } = useSnapshot(form);
  const { items, weeks, periods, weekCounts } = useMemo(() => gridData(courses), [courses]);
  const grid = items.length > 0;
  useEffect(() => {
    setCell(null);
  }, [courses]);

  function toggleDisplayField(field: keyof AppState["timetableDisplay"]) {
    state.timetableDisplay[field] = !state.timetableDisplay[field];
    state.openMenu = null;
  }

  useEffect(() => {
    const splitter = document.getElementById("detail-splitter");
    const panel = document.getElementById("tab-timetable");
    if (!splitter || !panel) return;
    let active = false;
    const onPointerDown = (e: PointerEvent) => {
      e.preventDefault();
      active = true;
      splitter.classList.add("is-dragging");
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!active) return;
      const rect = panel.getBoundingClientRect();
      const next = clamp(
        rect.bottom - e.clientY,
        110,
        Math.max(110, Math.min(window.innerHeight * 0.5, panel.clientHeight - 120)),
      );
      document.documentElement.style.setProperty("--detail-height", `${next}px`);
      window.localStorage.setItem(DETAIL_HEIGHT_KEY, String(next));
    };
    const onPointerUp = () => {
      if (!active) return;
      active = false;
      splitter.classList.remove("is-dragging");
    };
    splitter.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      splitter.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      splitter.classList.remove("is-dragging");
    };
  }, [grid]);

  const creditMap = new Map<number, number>();
  for (const { credits } of courses) {
    if (credits != null) creditMap.set(credits, (creditMap.get(credits) ?? 0) + 1);
  }
  const creditBreakdown = [...creditMap]
    .map(([credit, count]) => ({ credit, count }))
    .sort((a, b) => b.credit - a.credit);
  const localTotalCredit = creditBreakdown.reduce((sum, c) => sum + c.credit * c.count, 0);

  const displayFields: [keyof AppState["timetableDisplay"], string][] = [
    ["courseName", "课程名"],
    ["location", "地点"],
    ["credit", "学分"],
    ["teacher", "教师"],
    ["weeks", "周次"],
    ["time", "时间"],
  ];

  return (
    <div id="tab-timetable" className="flex flex-col flex-1 min-h-0">
      <div className="flex shrink-0 flex-wrap items-center gap-2 min-h-[34px] py-[3px] px-1.5 bg-card border-b border-border">
        {toolbar}
        <Button size="sm" variant="ghost" disabled={!courses.length} onClick={() => setExporting(true)}>
          <Download />
          导出
        </Button>
        {exporting && (
          <TimetableExportDialog
            source={data.source}
            form={form}
            courses={courses}
            onClose={() => setExporting(false)}
          />
        )}
        {grid && (
          <div className="flex items-center gap-1">
            <Menu
              open={snap.openMenu === "timetable-display-menu"}
              onOpenChange={(open) => {
                state.openMenu = open ? "timetable-display-menu" : null;
              }}
            >
              <MenuTrigger render={<Button variant="ghost" size="sm" />}>
                <SlidersHorizontal aria-hidden="true" />
                显示
              </MenuTrigger>
              <MenuPopup>
                {displayFields.map(([field, label]) => (
                  <MenuCheckboxItem
                    key={field}
                    variant="switch"
                    checked={snap.timetableDisplay[field]}
                    onCheckedChange={() => toggleDisplayField(field)}
                  >
                    {label}
                  </MenuCheckboxItem>
                ))}
              </MenuPopup>
            </Menu>
            <WeekSelect
              week={week}
              max={weeks}
              counts={weekCounts}
              allWeeksLabel="全周"
              onChange={(value) => {
                form.week = value;
                setCell(null);
              }}
            />
            {cell && (
              <Button size="xs" variant="outline" onClick={() => setCell(null)}>
                全部明细
              </Button>
            )}
          </div>
        )}
        <div className="flex items-center gap-1 ml-auto">
          <span className="text-xs whitespace-nowrap text-muted-foreground px-1">
            {data.summary.className && data.summary.className + " · "}
            {courses.length} 门
          </span>
          {creditMap.size > 0 && (
            <Popover>
              <PopoverTrigger render={<Button variant="outline" size="sm" />}>
                {courses.some((c) => c.credits == null) ? "已知学分 " : "学分 "}
                {localTotalCredit.toFixed(1)}
                {data.summary.maxCredit != null && "/" + data.summary.maxCredit}
              </PopoverTrigger>
              <PopoverPopup align="start">
                <PopoverTitle>学分分布</PopoverTitle>
                <div className="text-xs text-muted-foreground mt-1 mb-2">
                  本地计算总学分：{localTotalCredit.toFixed(1)}
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-muted-foreground">
                      <th className="text-left pr-4 pb-1 font-medium">学分</th>
                      <th className="text-right pb-1 font-medium">课程数</th>
                    </tr>
                  </thead>
                  <tbody>
                    {creditBreakdown.map(({ credit, count }) => (
                      <tr key={credit} className="text-muted-foreground">
                        <td className="pr-4 py-0.5">{credit.toFixed(1)}</td>
                        <td className="text-right py-0.5">{count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </PopoverPopup>
            </Popover>
          )}
        </div>
      </div>
      {notice}
      {grid && (
        <>
          <div className="timetable-wrap">
            <WeekGrid
              items={items}
              periods={periods}
              merge
              week={week}
              showOtherWeeks
              renderCell={(props) => <TimetableCell {...props} cell={cell} onSelect={setCell} />}
            />
          </div>
          <div
            id="detail-splitter"
            className="splitter splitter-horizontal relative z-[2] select-none touch-none bg-background flex-none h-1.5 self-stretch cursor-row-resize"
            aria-hidden="true"
          ></div>
        </>
      )}
      <TimetableDetail courses={courses} data={data} cell={cell} grid={grid} />
    </div>
  );
}
