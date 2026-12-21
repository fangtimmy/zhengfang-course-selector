import { z } from "zod";
import { sourceSchema } from "./client/course-query";

const text = z.string();
const integer = z.number().int();
const category = z.object({
  id: integer,
  name: text,
  kklxdm: text,
  xkkzId: text,
  grade: text,
  zyhId: text,
  order: text,
});
const credit = { creditText: text, creditValue: z.number().nullable() };
const course = z.object({
  categoryId: integer,
  kchId: text,
  courseNo: text,
  courseName: text,
  classCount: integer,
  ...credit,
});
const teachingClass = z.object({
  kchId: text,
  jxbId: text,
  doJxbId: text.describe("单个教学班选退课提交标识"),
  courseName: text,
  classNo: text,
  index: integer,
  teacherName: text,
  teacherTitle: text,
  teacherJghId: text,
  location: text,
  sksj: text,
  slots: z.array(z.tuple([integer, integer, integer])).describe("周次、星期、节次，从 1 开始"),
  capacity: text,
  selectedCount: text,
  courseProperty: text,
  academy: text,
  remark: text,
  ...credit,
});
const timetable = z.object({
  entries: z.array(
    teachingClass.extend({
      name: text,
      categoryId: integer.nullable(),
      cxbj: text,
      kklxmc: text,
      zixf: text,
      sxbj: text,
      sfktk: text,
      rawData: z.record(text, z.unknown()),
    }),
  ),
  selectedCourseIds: z.array(text),
  selectedClassIds: z.array(text),
  selectedDoJxbIds: z.array(text),
  currentCredit: z.number(),
  maxCredit: z.number(),
  updatedAt: integer.describe("Unix 毫秒"),
  stale: z.boolean().describe("为 true 时先用 refresh=1 刷新课表，再继续选退课"),
});
const categories = z.object({ items: z.array(category) });
const options = z.array(z.object({ value: text, label: text }));
const accounts = z.object({
  sessionId: text,
  activeAccountId: text.nullable(),
  accounts: z.array(
    z.object({
      id: text,
      studentNumber: text,
      baseUrl: text.nullable(),
      saved: z.boolean(),
      loggedIn: z.boolean(),
    }),
  ),
});
const login = z.object({
  ok: z.boolean(),
  accountId: text,
  sessionId: text,
  studentNumber: text,
});
const mutation = z.object({ ok: z.boolean(), message: text, timetable });
const plan = z.looseObject({
  index: integer,
  items: z.array(teachingClass.extend({ categoryId: integer, courseKey: text, credits: z.number() }).loose()),
  credits: z.number(),
  warnings: z.array(text),
});
const page = z.object({ planId: text, plans: z.array(plan) });
const state = z.looseObject({
  candidates: z.array(
    z.looseObject({
      key: text,
      kchId: text,
      categoryId: integer,
      courseName: text,
      credits: z.number(),
      required: z.boolean(),
      pinnedClassNos: z.array(text),
      classes: z.array(teachingClass.loose()),
      classesLoaded: z.boolean(),
      stale: z.boolean(),
    }),
  ),
  rules: z.looseObject({ rules: z.array(z.looseObject({ id: text, type: text, enabled: z.boolean() })) }),
  catalogs: z.looseObject({}),
  latestPlan: text.optional(),
});
const result = z.object({ state });
const ok = z.object({ ok: z.boolean() });
const ranking = page.extend({ totalFamilies: integer, truncated: z.boolean() }).loose();
export const responses: Record<string, z.ZodType> = {
  "/health": ok,
  "/logout": ok,
  "/logs/clear": ok,
  "/login": login,
  "/login/cookie": login,
  "/accounts": accounts,
  "/accounts/switch": accounts,
  "/accounts/forget": accounts,
  "/bootstrap": z.looseObject({
    ...accounts.shape,
    authenticated: z.boolean(),
    baseUrl: text,
    sessionExpired: z.boolean(),
    timetable: timetable.nullable(),
    categories,
  }),
  "/categories": categories,
  "/tree/state": categories,
  "/timetable": timetable,
  "/timetables/sources": z.array(z.object({ value: sourceSchema, label: text })),
  "/timetables/options": z.object({
    source: sourceSchema,
    years: options,
    terms: options,
    classes: options,
    year: text,
    term: text,
  }),
  "/timetables/query": z.object({
    className: text,
    entries: z.array(
      z.object({
        name: text,
        courseCode: text,
        section: text,
        location: text,
        teacher: text,
        credits: text,
        weeks: text,
        periods: text,
        day: integer.nullable(),
        slots: z
          .array(z.tuple([integer, integer, integer]))
          .describe("周次、星期、节次，未排时间的课程为空数组"),
        notes: text,
      }),
    ),
  }),
  "/classes": course.extend({ classes: z.array(teachingClass), loadedAt: integer }),
  "/courses/search": z.object({
    categoryId: integer,
    page: integer,
    nextPage: integer,
    hasMore: z.boolean(),
    count: integer,
    courses: z.array(course),
  }),
  "/course-filter-options": z.looseObject({
    page: integer,
    hasMore: z.boolean(),
    items: z.array(z.looseObject({ value: text, label: text })),
  }),
  "/choose": mutation,
  "/withdraw": mutation,
  "/schedule/state": state,
  "/schedule/solve": ranking,
  "/schedule/plans": page,
  "/schedule/candidates": result.extend({
    added: integer,
    updated: integer,
    unresolved: z.array(z.looseObject({ kchId: text, courseName: text })),
  }),
  "/schedule/candidates/update": result,
  "/schedule/candidates/remove": result,
  "/schedule/candidates/clear": result,
  "/schedule/load": result.extend({ loaded: integer, failed: z.array(z.object({ key: text, error: text })) }),
  "/schedule/rules": z.object({ rules: state.shape.rules, ranking: ranking.optional() }),
  "/settings": z.object({ disableSslVerify: z.boolean() }),
  "/logs": z.object({
    items: z.array(z.looseObject({ id: integer, type: text, message: text, timestamp: text })),
  }),
  "/addresses/test": z.object({
    items: z.array(z.looseObject({ url: text, ok: z.boolean(), ms: integer, message: text })),
  }),
  "/courses/export": z.looseObject({
    exportedAt: text,
    courseCount: integer,
    classCount: integer,
    categories: z.array(
      category.extend({ courses: z.array(course.extend({ classes: z.array(teachingClass) }).loose()) }),
    ),
  }),
  "/academic-status": z.looseObject({
    summary: z.looseObject({}),
    nodes: z.array(z.looseObject({ id: text, name: text })),
  }),
  "/academic-gpa-detail": z.array(z.looseObject({})),
  "/academic-node-courses": z.array(z.looseObject({ kchId: text, name: text, statusType: text })),
  "/academic-course-detail": z.looseObject({ kchId: text }),
  "/course-detail": z.object({ detail: z.looseObject({}) }),
  "/teacher-detail": z.object({ detail: z.looseObject({}) }),
};
