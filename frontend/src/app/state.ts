import type {
  View,
  Bootstrap,
  Tab,
  Schedule,
  Category,
  Entity,
  Section,
  FilterOption,
  Picker,
  Timetable,
  AcademicStatus,
  AcademicNode,
  NodeCourses,
  Detail,
  Modal,
  SpeedRow,
  LogEntry,
  Course,
} from "./types";
import { createQueryState } from "../features/query/query";
import { proxy } from "valtio";

const initialState = () => ({
  bootstrap: null as Bootstrap | null,
  auth: {
    loginVisible: true,
    pending: false,
    loginStatus: "",
    loginTab: "",
    baseUrl: "",
    customBaseUrl: "",
    disableSslVerify: true,
    studentNumber: "",
    password: "",
    saveCredentials: false,
    cookieInput: "",
  },
  speedModalVisible: false,
  speedRows: [] as SpeedRow[],
  openMenu: null as string | null,
  categories: [] as Category[],
  courseEntities: {
    categories: {} as Record<string, Category>,
    courses: {} as Record<string, Record<string, Entity>>,
    classes: {} as Record<string, Record<string, Section>>,
  },
  filters: { conflict: true, credit: false, completed: true, noCapacity: false, highlightCapacity: true },
  search: { query: "", scope: "all" },
  courseTabs: [] as Tab[],
  activeCourseTabId: "default",
  nextCourseTabId: 1,
  filterOptions: {} as Record<
    string,
    { items: FilterOption[]; loaded: boolean; page: number; hasMore: boolean }
  >,
  loadingFilterOptions: new Set(),
  filterPicker: null as Picker | null,
  treeVersion: 0,
  sidebarCollapsed: false,
  timetable: {
    entries: [],
    selectedCourseIds: [],
    selectedClassIds: [],
    selectedDoJxbIds: [],
    maxCredit: 32,
    currentCredit: 0,
    updatedAt: 0,
    stale: false,
  } as Timetable,
  timetableDisplay: {
    courseName: true,
    location: true,
    credit: false,
    teacher: false,
    weeks: false,
    time: false,
  },
  academicStatus: null as AcademicStatus | null,
  academicExpandedNodes: new Set(),
  academicCourseDetail: null as Detail | null,
  academicGpaDetail: null as { year: string; courseNature: string; credits: string; gpa: string }[] | null,
  academicNodeCourses: {} as NodeCourses,
  academicLoading: false,
  academicVersion: 0,
  academicFilters: {
    suggestedTerm: "all",
    statusType: "all",
    courseNature: "all",
    nodeStatus: "all",
  },
  displayWeek: 1,
  enrolling: false,
  timetableVersion: 0,
  activeTab: "home",
  query: createQueryState(),
  enrollment: { loading: false, error: "" },
  schedule: {
    loaded: false,
    loading: false,
    solving: false,
    activeView: "candidates",
    candidates: [],
    rules: { rules: [] },
    catalogs: { rules: [], weekdays: [], periods: 13, maxWeek: 19, weeks: [] },
    credit: { max: 0, current: 0, remaining: 0 },
    plans: [],
    planMeta: null,
    status: "",
    selectedPlanIndex: 0,
  } as Schedule,
  logSince: 0,
  selectedCell: null as { day: number; jieci: number } | null,
  modalClass: null as Modal | null,
  courseDetail: null as Detail | null,
  teacherDetail: null as Detail | null,
  rawContentValue: "",
  rawContentMode: "html",
  rawModalVisible: false,
  rawModalTitle: "教务原始网页",
  rawPreviewVisible: true,
  rawTab: "preview",
  rawPreviewSrcdoc: "",
  logFilterType: "all",
  logItems: [] as LogEntry[],
  logDetailKey: null as string | null,
  logEntries: new Map<string, LogEntry>(),
});

export const state = proxy(initialState());

export function resetWorkspace() {
  const fresh = initialState();
  // The scheduler keeps a reference to this proxy across account changes.
  Object.assign(state.schedule, fresh.schedule);
  Object.assign(state, fresh, {
    schedule: state.schedule,
    auth: state.auth,
    bootstrap: state.bootstrap,
    sidebarCollapsed: state.sidebarCollapsed,
    timetableDisplay: state.timetableDisplay,
  });
}

export function selectedCourseIds() {
  return new Set(state.timetable.selectedCourseIds || []);
}

export function selectedClassIds() {
  return new Set(state.timetable.selectedClassIds || []);
}

export function selectedDoJxbIds() {
  return new Set(state.timetable.selectedDoJxbIds || []);
}

export function isSelectedCourse(course: Course) {
  return selectedCourseIds().has(course.kchId);
}

export function isSelectedClass(item: View<Section>) {
  return selectedClassIds().has(item.jxbId) || selectedDoJxbIds().has(item.doJxbId);
}

export function remainingCredit() {
  return Math.max(0, (state.timetable.maxCredit || 0) - (state.timetable.currentCredit || 0));
}

export function occupiedSlotSet() {
  const set = new Set<string>();
  for (const entry of state.timetable.entries) {
    for (const slot of entry.slots || []) {
      set.add(slot.join("-"));
    }
  }
  return set;
}

export function courseExceedsCredit(course: Course) {
  return !isSelectedCourse(course) && course.creditValue !== null && course.creditValue > remainingCredit();
}

export function classConflicts(item: View<Section>) {
  const occupied = occupiedSlotSet();
  return (item.slots || []).some((slot) => occupied.has(slot.join("-")));
}

export function classHasCapacity(item: View<Section>) {
  return Number(item?.capacity || 0) > Number(item?.selectedCount || 0);
}

export function classMuted(course: Course, item: View<Section>) {
  if (isSelectedClass(item)) return false;
  if (state.filters.completed && courseCompleted(course)) return true;
  if (state.filters.credit && courseExceedsCredit(course)) return true;
  if (state.filters.conflict && classConflicts(item)) return true;
  if (state.filters.noCapacity && !classHasCapacity(item)) return true;
  return false;
}

export function classConflictMuted(item: View<Section>) {
  return state.filters.conflict && classConflicts(item) && !isSelectedClass(item);
}

export function courseMuted(categoryId: number, course: Course) {
  if (isSelectedCourse(course)) return false;
  if (state.filters.completed && courseCompleted(course)) return true;
  if (state.filters.credit && courseExceedsCredit(course)) return true;
  if (!state.filters.conflict) return false;
  const classStore = state.courseEntities.classes[categoryId] || {};
  const entity = state.courseEntities.courses[categoryId]?.[course.kchId];
  const classItems = (entity?.classIds || []).map((key) => classStore[key]).filter(Boolean);
  if (!classItems || !classItems.length) return false;
  return classItems.every((item) => classMuted(course, item));
}

export function completedCourseIds() {
  const ids = new Set<string>();
  const visit = (node: AcademicNode) => {
    const cached = state.academicNodeCourses[node.id];
    if (Array.isArray(cached)) {
      for (const course of cached) {
        if (course.statusType === "passed" || course.statusType === "substituted") {
          if (course.kchId) ids.add(String(course.kchId));
          if (course.kch) ids.add(String(course.kch));
        }
      }
    }
    for (const course of node?.courses || []) {
      if (course.statusType === "passed" || course.statusType === "substituted") {
        if (course.kchId) ids.add(String(course.kchId));
        if (course.kch) ids.add(String(course.kch));
      }
    }
    for (const child of node?.children || []) visit(child);
  };
  for (const node of state.academicStatus?.nodes || []) visit(node);
  return ids;
}

export function courseCompleted(course: Course) {
  return completedCourseIds().has(String(course.kchId));
}
