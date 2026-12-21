import { useState } from "react";
import { useSnapshot } from "valtio";
import type { Course, QueryResult } from "../../../../server/client/course-query";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import { Dialog, DialogHeader, DialogTitle, DialogPopup, DialogPanel } from "../../components/ui/dialog";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "../../components/ui/table";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../../components/ui/menu";
import { CalendarX, CircleMinus, Ellipsis, Eye } from "lucide-react";

export function courseColumns(courses: Course[]) {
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
  return visible;
}

export function CourseList({
  courses,
  data,
  columns,
  inspect,
}: {
  courses: Course[];
  data: QueryResult;
  columns: ReturnType<typeof courseColumns>;
  inspect: (course: Course) => void;
}) {
  const app = useAppContext();
  const { enrolling, timetable } = useSnapshot(state);
  const [sort, setSort] = useState({ field: "", direction: 1 });
  const column = columns.find(({ label }) => label === sort.field);
  let rows = courses;
  if (column) {
    const collator = new Intl.Collator("zh-CN", { numeric: true });
    rows = courses.toSorted(
      (a, b) => sort.direction * collator.compare(column.get(a) || "", column.get(b) || ""),
    );
  }
  return (
    <div className="timetable-list">
      {!rows.length ? (
        <div
          role="status"
          className="h-full flex items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <CalendarX className="size-4" />
          当前条件下暂无课程
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {columns.map(({ label }) => (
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
              <TableHead className="w-9 p-0">
                <span className="sr-only">操作</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((course) => {
              const withdraw = course.actions.find((action) => action.type === "withdraw");
              return (
                <TableRow key={course.id}>
                  {columns.map(({ label, get }) => (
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
    </div>
  );
}

export function CourseDetail({ detail, close }: { detail: Course; close: () => void }) {
  const detailFields: Record<string, string | null | undefined> = {
    课程号: detail.courseCode,
    教学班: detail.section,
    课程类型: detail.courseType,
    学分: detail.credits?.toFixed(1),
    教师: detail.teachers.join("、"),
    时间: detail.timeText,
    地点: detail.location,
    状态: detail.status.label,
    ...detail.details,
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-7 text-base">{detail.name}</DialogTitle>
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
  );
}
