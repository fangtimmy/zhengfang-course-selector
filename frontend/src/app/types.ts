import type { Session } from "../../../server/session";
import type { Academic, AcademicCourse } from "../../../server/client/academic";
import type { Course, Courses } from "../../../server/client/courses";
import type { Category, TeachingClass, Timetable } from "../../../server/client/parse";
import type { ScheduleState, Workspace } from "../../../server/schedule/workspace";
import type { Ranking } from "../../../server/schedule/solver";
import type { LogEntry } from "../../../shared/jobs";
import type { state } from "./state";
import type { createApp } from "./create-app";
export type { AcademicCourse, Course, Category, TeachingClass, Timetable, ScheduleState, Ranking, LogEntry };
export type Initial = Awaited<ReturnType<Session["bootstrap"]>>;
export type Bootstrap = Omit<Initial, "addressChoices"> & {
  addressChoices: (Initial["addressChoices"][number] & { latencyMs?: number })[];
};
export type Probe = Awaited<ReturnType<Session["probe"]>>;
export type Result<K extends "load" | "save" | "add" | "page"> = Awaited<ReturnType<Workspace[K]>>;
export type Catalogs = ScheduleState["catalogs"];
export type Spec = Catalogs["rules"][number];
export type Rule = ScheduleState["rules"]["rules"][number];
export type Draft = Omit<Rule, "id"> & { id?: string };
export type Plan = Ranking["plans"][number];
export type PlanItem = Omit<
  Plan["items"][number],
  "categoryId" | "credits" | "alternates" | "alternateCount" | "required" | "margin"
> & {
  color?: number | string;
  fixed?: boolean;
  categoryId: number | null;
  credits: number | null;
  alternates?: Plan["items"][number]["alternates"];
  alternateCount?: number;
  required?: boolean;
  margin?: number | null;
};
export type Candidate = ScheduleState["candidates"][number];
export type FiltersState = AppState["academicFilters"];
export type AuthResult = Awaited<ReturnType<Session["login"]>>;
export type CoursePage = Awaited<ReturnType<Courses["page"]>>;
export type AcademicStatus = Awaited<ReturnType<Academic["status"]>>;
export type AcademicNode = AcademicStatus["nodes"][number];
export type NodeCourses = Record<string, AcademicCourse[] & { __loading?: boolean; __error?: boolean }>;
export type AppState = typeof state;
export type App = ReturnType<typeof createApp>;
export type Feature = { state: AppState; getApp: () => App };
export type View<T> = import("valtio").Snapshot<T>;
export type Status = "selected" | "pending";
export type Entry = Timetable["entries"][number];
export type Section = TeachingClass & {
  classKey?: string;
  categoryId?: number | null;
  courseNo?: string;
  jxbh?: string;
};
export type Entity = Course & {
  classIds?: string[];
  classesLoaded?: boolean;
  classes?: Section[];
  sources?: Record<string, unknown>;
  raw?: unknown;
};
export type FilterOption = {
  value: string;
  label: string;
  displayLabel?: string;
  raw?: Record<string, string>;
};
export type FilterValue = string | FilterOption;
export type Filters = { keyword: string } & Record<
  | "collegeIds"
  | "majorIds"
  | "teachingCollegeIds"
  | "gradeIds"
  | "courseCategoryIds"
  | "courseNatureIds"
  | "courseOwnershipIds"
  | "teachingModeIds"
  | "weekdayIds"
  | "periodIds"
  | "credits"
  | "classNames"
  | "recommended"
  | "hasCapacity"
  | "timeConflict"
  | "retake",
  FilterValue[]
>;
export type FilterKey = Exclude<keyof Filters, "keyword">;
export type Picker = {
  tabId: string;
  page: number;
  type: string;
  field: FilterKey;
  title: string;
  label?: string;
  parent: { collegeId?: string };
  query: string;
  selected: FilterValue[];
};
export type Bucket = {
  queryKey?: string;
  count?: number;
  courseIds: string[];
  hasMore: boolean;
  nextPage: number;
  loaded: boolean;
  loadedPages: number[];
};
export type Tree = {
  items: (Category &
    Partial<{
      courses: Entity[];
      hasMore: boolean;
      nextPage: number;
      coursesLoaded: boolean;
      loadedPages: number[];
    }>)[];
};
export interface Tab {
  id: string;
  title: string;
  type: string;
  query: string;
  scope?: string;
  localFilter: string;
  appliedScope: string;
  draftFilters: Filters;
  appliedFilters: Filters;
  results: Record<string, Bucket>;
  expandedCategories: Set<number>;
  expandedCourses: Set<string>;
  loadingCategories: Set<number>;
  loadingCourses: Set<string>;
  selection: { courses: Record<string, string>; classes: Record<string, string> };
  scrollTop: number;
}
export interface Schedule extends Omit<ScheduleState, "latestPlan"> {
  loaded: boolean;
  loading: boolean;
  solving: boolean;
  activeView: string;
  plans: Ranking["plans"];
  planMeta: Ranking | null;
  status: string;
  selectedPlanIndex: number;
}
export type Modal = { entry?: View<Entry>; item?: Section; categoryId?: number; course?: Course };
export type SpeedRow = {
  url: string;
  label: string;
  statusClass: string;
  status: string;
  ms: string;
  message: string;
};
export type Detail = {
  _loading?: boolean;
  _error?: boolean;
  hoursBreakdown?: { item: string; weekly: string; total: string; mark: string }[];
} & Partial<
  Record<
    | "kchId"
    | "courseCode"
    | "code"
    | "name"
    | "englishName"
    | "academy"
    | "credits"
    | "category"
    | "ownership"
    | "director"
    | "isPracticeText"
    | "practiceWeeks"
    | "prerequisites"
    | "gradeLevel"
    | "canAudit"
    | "makeupExam"
    | "quickSelect"
    | "startYear"
    | "targetAudience"
    | "remarks"
    | "introductionZh"
    | "introductionEn"
    | "syllabusZh"
    | "syllabusEn"
    | "introduction"
    | "syllabus"
    | "weeklyHours"
    | "term"
    | "canRetake"
    | "isPractice"
    | "pinyin"
    | "gender"
    | "department"
    | "education"
    | "email"
    | "research"
    | "office"
    | "title"
    | "totalHours",
    string
  >
>;
