import { z } from "zod";
import { ApiError, type Progress } from "../jobs";
import { timetable, type Slot, type Timetable } from "./parse";
import type { Academic, AcademicCourse } from "./academic";
import type { Courses } from "./courses";
import type { PublishedTimetable, Timetables, TimetableOptions } from "./timetables";
import type { Textbooks } from "./textbooks";
import type { Row } from "./http";

export const sourceLabels = {
  selected: "选课时课表",
  personal: "个人课表",
  class: "班级课表",
  academic: "学业情况",
  textbooks: "教材预订",
} as const;
export type Source = keyof typeof sourceLabels;
export const sources = Object.entries(sourceLabels).map(([value, label]) => ({
  value: value as Source,
  label,
}));
export const sourceSchema = z.enum(sources.map((item) => item.value));
const id = z.string().trim().min(1);
const refresh = z.boolean().default(false);
const semester = z.object({ year: id, term: id });
const dated = semester.extend({ refresh });
export const querySchema = z.discriminatedUnion("source", [
  dated.extend({ source: z.literal("personal") }),
  dated.extend({ source: z.literal("class"), classId: id }),
  dated.extend({ source: z.literal("textbooks") }),
  z.object({ source: z.literal("selected"), ...semester.partial().shape, refresh }),
  z.object({ source: z.literal("academic"), refresh }),
]);
export type QueryInput = z.input<typeof querySchema>;
export type QueryOptions = TimetableOptions & { source: Source };
const number = z.number().int().positive();
const text = z.string();
const meetingSchema = z.object({
  weekday: number.max(7),
  periods: z.array(number.max(24)),
  weeks: z.array(number.max(53)),
  location: text,
  teacher: text,
});
const courseSchema = z.object({
  id,
  name: text,
  courseCode: text.nullable(),
  section: text,
  courseType: text,
  credits: z.number().nullable(),
  teachers: z.array(text),
  location: text,
  timeText: text,
  meetings: z.array(meetingSchema),
  status: z.object({ domain: text, code: text, label: text }),
  details: z.record(text, text),
  actions: z.array(z.object({ type: z.literal("withdraw"), kchId: id, doJxbId: id })),
});
export const resultSchema = z.object({
  source: sourceSchema,
  semester: semester.nullable(),
  courses: z.array(courseSchema),
  summary: z.object({
    count: z.number().int(),
    credits: z.number().nullable(),
    maxCredit: z.number().nullable(),
    className: text,
  }),
  updatedAt: z.number(),
  capabilities: z.object({ grid: z.boolean(), enrollment: z.boolean() }),
  stale: z.boolean(),
});
export type Course = z.infer<typeof courseSchema>;
export type QueryResult = z.infer<typeof resultSchema>;
type Meeting = z.infer<typeof meetingSchema>;
type Semester = z.infer<typeof semester>;

// Group periods only when their exact week sets match. A lab can start halfway through a term.
function meetings(slots: Slot[], location: string, teacher: string): Meeting[] {
  const result: Meeting[] = [];
  for (const [weekday, day] of Map.groupBy(slots, (slot) => slot[1])) {
    const groups = new Map<string, Meeting>();
    for (const [period, items] of Map.groupBy(day, (slot) => slot[2])) {
      const weeks = [...new Set(items.map(([week]) => week))].sort((a, b) => a - b);
      const key = weeks.join(",");
      let meeting = groups.get(key);
      if (!meeting) {
        meeting = { weekday, weeks, periods: [], location, teacher };
        groups.set(key, meeting);
      }
      meeting.periods.push(period);
    }
    result.push(...groups.values());
  }
  return result;
}

function course(
  id: string,
  name: string,
  courseCode: string,
  credits: string,
  status: Course["status"],
): Course {
  return {
    id,
    name,
    courseCode: courseCode || null,
    status,
    credits: credits.trim() && Number.isFinite(Number(credits)) ? Number(credits) : null,
    section: "",
    courseType: "",
    teachers: [],
    location: "",
    timeText: "",
    meetings: [],
    details: {},
    actions: [],
  };
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function published(data: PublishedTimetable, source: "personal" | "class") {
  const groups = Map.groupBy(data.entries, (entry) =>
    JSON.stringify([entry.courseCode || entry.name, entry.section, entry.name]),
  );
  return [...groups].map(([key, rows]) => {
    const first = rows[0];
    const item = course(key, first.name, first.courseCode, rows.find((row) => row.credits)?.credits || "", {
      domain: source,
      code: "published",
      label: "已发布",
    });
    item.section = first.section;
    item.teachers = unique(rows.map((row) => row.teacher));
    item.location = unique(rows.map((row) => row.location)).join("、");
    item.timeText = unique(
      rows.map((row) =>
        [row.day && "周" + " 一二三四五六日"[row.day], row.periods && "第" + row.periods + "节", row.weeks]
          .filter(Boolean)
          .join(" "),
      ),
    ).join("；");
    item.meetings = rows.flatMap((row) => meetings(row.slots, row.location, row.teacher));
    item.details = { 备注: unique(rows.map((row) => row.notes)).join("；") };
    return item;
  });
}

function selected(table: Timetable, active: boolean) {
  return table.entries.map((entry, index) => {
    const { kchId, doJxbId, sxbj } = entry;
    const item = course(doJxbId || entry.jxbId || kchId + ":" + index, entry.name, kchId, entry.creditText, {
      domain: "enrollment",
      code: sxbj,
      label: sxbj === "1" ? "已选上" : "待筛选",
    });
    item.section = entry.classNo;
    item.courseType = entry.kklxmc;
    item.teachers = unique(entry.teacherName.split("、"));
    item.location = entry.location;
    item.timeText = entry.sksj;
    item.meetings = meetings(entry.slots, entry.location, entry.teacherName);
    item.details = {
      教师职称: entry.teacherTitle,
      选课方式: entry.zixf === "1" ? "自选上" : "系统调整",
      重修: entry.cxbj === "1" ? "是" : "否",
      备注: entry.remark,
    };
    if (active && !table.stale && entry.sfktk === "1" && kchId && doJxbId)
      item.actions.push({ type: "withdraw", kchId, doJxbId });
    return item;
  });
}

function academicCourses(nodes: Awaited<ReturnType<Academic["status"]>>["nodes"]) {
  const courses = new Map<string, Course>();
  function add(row: AcademicCourse, node: string) {
    const code = row.kch || row.kchId;
    const key = row.kchId || code || row.name;
    if (courses.has(key)) return;
    const item = course(key, row.name, code, row.creditText, {
      domain: "academic",
      code: row.statusType,
      label: row.status || "未知",
    });
    item.courseType = row.courseNature || row.courseCategory;
    item.details = {
      培养方案: node,
      学期: [row.academicYear, row.term].filter(Boolean).join(" / "),
      建议修读: [row.suggestedYear, row.suggestedTerm].filter(Boolean).join(" / "),
      成绩: row.score || row.maxScore,
      绩点: row.gradePoint,
      学时: row.hoursText,
      课程类别: row.courseCategory,
    };
    courses.set(key, item);
  }
  function walk(list: typeof nodes) {
    for (const node of list) {
      for (const row of node.courses) add(row, node.name);
      walk(node.children);
    }
  }
  walk(nodes);
  return [...courses.values()];
}

function textbookCourse(row: Awaited<ReturnType<Textbooks["query"]>>["entries"][number], index: number) {
  const item = course(
    row.id || row.courseCode + ":" + index,
    row.name,
    row.courseCode,
    row.credits,
    row.status,
  );
  const book = row.textbook;
  item.teachers = unique(row.teacher.split("、"));
  item.location = row.location;
  item.section = row.section;
  item.courseType = row.courseType;
  item.timeText = row.timeText;
  item.meetings = meetings(row.slots, row.location, row.teacher);
  item.details = {
    教材: book.name,
    作者: book.author,
    出版社: book.publisher,
    版次: book.edition,
    ISBN: book.isbn,
    价格: book.price,
    数量: book.quantity,
    预订时间: book.reservationTime,
    选课时间: row.selectedAt,
  };
  return item;
}

function result(
  source: Source,
  semester: Semester | null,
  courses: Course[],
  updatedAt: number,
): QueryResult {
  const credits =
    courses.length && courses.every((item) => item.credits != null)
      ? courses.reduce((sum, item) => sum + (item.credits ?? 0), 0)
      : null;
  return {
    source,
    semester,
    courses,
    updatedAt,
    stale: false,
    summary: { count: courses.length, credits, maxCredit: null, className: "" },
    capabilities: { grid: courses.some((item) => item.meetings.length > 0), enrollment: false },
  };
}

// The selection results form uses JWXT term codes and works independently of textbook ordering.
function selectionOptions() {
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear() - Number(month < 8);
  const years = Array.from({ length: 8 }, (_, i) => ({
    value: String(year + 1 - i),
    label: year + 1 - i + "-" + (year + 2 - i),
  }));
  return {
    years,
    terms: [
      { value: "3", label: "1" },
      { value: "12", label: "2" },
      { value: "16", label: "3" },
    ],
    classes: [],
    year: String(year),
    term: month === 12 || month < 6 ? "12" : "3",
  };
}

export class CourseQuery {
  constructor(
    private timetables: Timetables,
    private courses: Courses,
    private academic: Academic,
    private textbooks: Textbooks,
  ) {}

  async options(p: Progress, source: Source, refresh = false): Promise<QueryOptions> {
    if (source === "personal" || source === "class")
      return { source, ...(await this.timetables.options(p, source, refresh)) };
    if (source === "textbooks") return { source, ...(await this.textbooks.options(p, refresh)), classes: [] };
    if (source === "selected") return { source, ...selectionOptions() };
    return { source, years: [], terms: [], classes: [], year: "", term: "" };
  }

  private async selection(p: Progress, input: Extract<QueryInput, { source: "selected" }>) {
    if (!!input.year !== !!input.term) throw new ApiError("请同时提供学年和学期");
    if (!input.year) {
      try {
        const table = await this.courses.loadTable(p, input.refresh);
        const { xkxnm: year, xkxqm: term } = this.courses.fields;
        const data = result(
          "selected",
          year && term ? { year, term } : null,
          selected(table, true),
          table.updatedAt,
        );
        data.capabilities.enrollment = true;
        data.stale = table.stale;
        data.summary.maxCredit = table.maxCredit;
        data.summary.credits = table.currentCredit;
        return data;
      } catch (error) {
        if (!(
          error instanceof ApiError && ["enrollment_closed", "enrollment_ineligible"].includes(error.code)
        ))
          throw error;
      }
    }
    const defaults = selectionOptions();
    const year = input.year || defaults.year;
    const term = input.term || defaults.term;
    p.report("正在查询学期选课结果");
    const rows = await this.courses.http.json<Row[]>(
      "/xsxk/zzxkyzb_cxZzxkYzbChoosedDisplay.html?doType=query&gnmkdm=N253512",
      p.signal,
      {
        xnm: year,
        xqm: term,
        xkxnm: year,
        xkxqm: term,
        "queryModel.showCount": "100",
        "queryModel.currentPage": "1",
      },
    );
    if (!Array.isArray(rows)) throw new ApiError("选课结果格式异常", "parse_error", 502);
    const table = timetable(rows, {}, []);
    return result("selected", { year, term }, selected(table, false), table.updatedAt);
  }

  async query(p: Progress, input: QueryInput): Promise<QueryResult> {
    const { source, refresh = false } = input;
    if (source === "selected") return this.selection(p, input);
    if (source === "academic") {
      const page = await this.academic.status(p, refresh, true);
      return result(source, null, academicCourses(page.nodes), Math.round(page.updatedAt * 1000));
    }
    const { year, term } = input;
    if (source === "textbooks") {
      const rows = await this.textbooks.query(p, year, term, refresh);
      return result(source, { year, term }, rows.entries.map(textbookCourse), rows.updatedAt);
    }
    const data = await this.timetables.query(
      p,
      year,
      term,
      source === "class" ? input.classId : undefined,
      refresh,
    );
    const response = result(source, { year, term }, published(data, source), data.updatedAt);
    response.summary.className = data.className;
    return response;
  }
}
