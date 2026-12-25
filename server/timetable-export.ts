import { z } from "zod";
import { buildCalendar, shortHash, type CalendarEntry } from "./calendar";
import { type Course, type QueryResult, sourceSchema } from "./client/course-query";
import { academicCourses } from "../shared/timetable";

export const exportSchema = z.object({
  source: sourceSchema,
  format: z.enum(["csv", "ics"]),
  start: z.string().optional().describe("日历必填，第 1 周周一 YYYY-MM-DD"),
  year: z.string().optional(),
  term: z.string().optional(),
  classId: z.string().optional(),
  status: z.string().optional().describe("学业情况的修读状态"),
  semester: z.string().optional().describe("学业情况的学期"),
  refresh: z.enum(["0", "1"]).optional(),
});

function calendarEntries(course: Course): CalendarEntry[] {
  const groups = Map.groupBy(course.meetings, (meeting) => JSON.stringify([meeting.location, meeting.teacher]));
  return Array.from(groups, ([key, meetings]) => ({
    name: course.name,
    kchId: groups.size === 1 ? course.id : course.id + "-" + shortHash(key, 8),
    classNo: course.section,
    creditText: course.credits?.toString(),
    teacherName: meetings[0].teacher,
    location: meetings[0].location,
    slots: meetings.flatMap(({ weekday, weeks, periods }) =>
      weeks.flatMap((week) => periods.map((period) => [week, weekday, period] as const)),
    ),
  }));
}

function csvField(value: string | number | undefined | null) {
  let text = String(value ?? "");
  if (typeof value === "string" && /^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function courseList(courses: Course[]) {
  const details = [...new Set(courses.flatMap((course) => Object.keys(course.details)))];
  const rows = [
    ["名称", "课程代码", "教学班", "课程类型", "学分", "教师", "时间", "地点", "状态", ...details],
    ...courses.map((course) => [
      course.name, course.courseCode, course.section, course.courseType, course.credits,
      course.teachers.join("、"), course.timeText, course.location, course.status.label,
      ...details.map((field) => course.details[field]),
    ]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

export function timetableFile(
  result: QueryResult,
  params: z.infer<typeof exportSchema>,
  student: string,
  start: number | null,
) {
  const courses = result.source === "academic"
    ? academicCourses(result.courses, params.status, params.semester)
    : result.courses;
  const body = start === null
    ? courseList(courses)
    : buildCalendar(courses.flatMap(calendarEntries), { start, student });
  return new Response(body, {
    headers: {
      "Content-Type": (start === null ? "text/csv" : "text/calendar") + "; charset=utf-8",
      "Content-Disposition": 'attachment; filename="timetable.' + params.format + '"',
      "Cache-Control": "no-store",
    },
  });
}
