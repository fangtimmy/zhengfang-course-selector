import type {
  Feature,
  Category,
  CoursePage,
  Entity,
  Section,
  Tab,
  Tree,
  Filters,
  FilterValue,
  FilterOption,
  Timetable,
} from "../../app/types";
import { apiGet, apiPost } from "../../api/client";
import { SIDEBAR_COLLAPSED_KEY } from "../../shared/constants";
import { downloadJson } from "../../shared/utils";
import { createTreeRenderer } from "./render";

export function createTreeFeature({ state, getApp }: Feature) {
  const emptyBucket = { courseIds: [], courses: [], hasMore: false, nextPage: 1, loaded: false };
  const tabsKey = () => "jwxt:course-tabs:v1:" + state.bootstrap?.activeAccountId;

  function selectionStateValue(value: string | undefined) {
    return value === "include" || value === "exclude" ? value : "inherit";
  }

  function courseSelectionKey(categoryId: number, kchId: string) {
    return `${categoryId}:${kchId}`;
  }

  function classSelectionKey(categoryId: number, kchId = "", classItem?: Section) {
    const classNo = String(classItem?.classNo || classItem?.jxbId || classItem?.doJxbId || "");
    return `${categoryId}:${kchId}:${classNo}`;
  }

  function selectionCycle(current: string) {
    if (current === "include") return "exclude";
    if (current === "exclude") return "inherit";
    return "include";
  }

  function selectionState(type: string, categoryId: number, kchId = "", classItem?: Section) {
    if (type === "category") return "inherit";
    const sel = activeCourseTab().selection;
    if (type === "course") return selectionStateValue(sel.courses[courseSelectionKey(categoryId, kchId)]);
    return selectionStateValue(sel.classes[classSelectionKey(categoryId, kchId, classItem)]);
  }

  function effectiveSelection(type: string, categoryId: number, kchId = "", classItem?: Section) {
    const current = selectionState(type, categoryId, kchId, classItem);
    if (current === "include") return true;
    if (current === "exclude") return false;
    if (type === "category") return false;
    if (type === "course") return false;
    return effectiveSelection("course", categoryId, kchId);
  }

  function selectionVisualState(type: string, categoryId: number, kchId = "", classItem?: Section) {
    const current = selectionState(type, categoryId, kchId, classItem);
    if (current === "include") return "include";
    if (current === "exclude") return "exclude";
    return effectiveSelection(type, categoryId, kchId, classItem) ? "inherited" : "inherit";
  }

  function setSelectionState(
    type: string,
    categoryId: number,
    kchId: string,
    classItem: Section | null | undefined,
    value: string | undefined,
  ) {
    const normalized = selectionStateValue(value);
    const sel = activeCourseTab().selection;
    if (type === "category") return;
    if (type === "course") {
      const key = courseSelectionKey(categoryId, kchId);
      if (normalized === "inherit") delete sel.courses[key];
      else sel.courses[key] = normalized;
      return;
    }
    const key = classSelectionKey(categoryId, kchId, classItem ?? undefined);
    if (normalized === "inherit") delete sel.classes[key];
    else sel.classes[key] = normalized;
  }

  function toggleCategorySelection(categoryId: number) {
    const courses = tabBucket(categoryId).courses || [];
    if (!courses.length) {
      renderTree();
      return;
    }
    const states = courses.map((course) => selectionState("course", categoryId, course.kchId));
    const allInclude = states.every((state) => state === "include");
    const allExclude = states.every((state) => state === "exclude");
    const next = allInclude ? "exclude" : allExclude ? "inherit" : "include";
    for (const course of courses) setSelectionState("course", categoryId, course.kchId, undefined, next);
    renderTree();
  }

  function toggleCourseSelection(categoryId: number, kchId: string) {
    const next = selectionCycle(selectionState("course", categoryId, kchId));
    setSelectionState("course", categoryId, kchId, undefined, next);
    renderTree();
  }

  function toggleClassSelection(categoryId: number, kchId = "", classItem?: Section) {
    const next = selectionCycle(selectionState("class", categoryId, kchId, classItem));
    setSelectionState("class", categoryId, kchId, classItem, next);
    renderTree();
  }

  function clearTreeSelection() {
    const sel = activeCourseTab().selection;
    sel.courses = {};
    sel.classes = {};
    renderTree();
  }

  function hasExplicitClassSelection(categoryId: number, kchId: string) {
    const prefix = `${categoryId}:${kchId}:`;
    const sel = activeCourseTab().selection;
    return Object.keys(sel.classes).some((key) => key.startsWith(prefix));
  }

  function hasExplicitCourseSelection(categoryId: number) {
    const coursePrefix = `${categoryId}:`;
    const sel = activeCourseTab().selection;
    if (Object.keys(sel.courses).some((key) => key.startsWith(coursePrefix))) return true;
    return Object.keys(sel.classes).some((key) => key.startsWith(coursePrefix));
  }

  function categorySelectionDisplayState(categoryId: number) {
    const courses = tabBucket(categoryId).courses || [];
    if (!courses.length) return hasExplicitCourseSelection(categoryId) ? "partial" : "inherit";
    const states = courses.map((course) => selectionState("course", categoryId, course.kchId));
    const allInclude = states.length > 0 && states.every((state) => state === "include");
    const allExclude = states.length > 0 && states.every((state) => state === "exclude");
    const anyExplicit = states.some((state) => state !== "inherit") || hasExplicitCourseSelection(categoryId);
    if (allInclude) return "include";
    if (allExclude) return "exclude";
    return anyExplicit ? "partial" : "inherit";
  }

  function selectionDisplayState(type: string, categoryId: number, kchId = "", classItem?: Section) {
    if (type === "category") return categorySelectionDisplayState(categoryId);
    const current = selectionState(type, categoryId, kchId, classItem);
    if (current === "include") return "include";
    if (current === "exclude") return "exclude";
    if (type === "course" && hasExplicitClassSelection(categoryId, kchId)) return "partial";
    return selectionVisualState(type, categoryId, kchId, classItem);
  }

  function selectionStats() {
    const sel = activeCourseTab().selection;
    const courseCount = Object.keys(sel.courses).length;
    const classCount = Object.keys(sel.classes).length;
    const includeCount = [...Object.values(sel.courses), ...Object.values(sel.classes)].filter(
      (value) => value === "include",
    ).length;
    const excludeCount = [...Object.values(sel.courses), ...Object.values(sel.classes)].filter(
      (value) => value === "exclude",
    ).length;
    return {
      categoryCount: 0,
      courseCount,
      classCount,
      includeCount,
      excludeCount,
      total: courseCount + classCount,
    };
  }

  function nearestAncestorExplicitState(type: string, categoryId: number, kchId: string) {
    if (type === "category" || type === "course") return null;
    const courseState = selectionState("course", categoryId, kchId);
    if (courseState !== "inherit") return courseState;
    return null;
  }

  function buildSelectionRule() {
    const sel = activeCourseTab().selection;
    const includes = [];
    const excludes = [];
    for (const [key, value] of Object.entries(sel.courses)) {
      const [cat, kchId] = key.split(":");
      const categoryId = Number(cat);
      const ancestorState = nearestAncestorExplicitState("course", categoryId, kchId);
      if (value === "include") {
        if (ancestorState !== "include") includes.push({ type: "course", categoryId, kchId });
      } else if (value === "exclude" && ancestorState === "include") {
        excludes.push({ type: "course", categoryId, kchId });
      }
    }
    for (const [key, value] of Object.entries(sel.classes)) {
      const [cat, kchId, classNo] = key.split(":");
      const categoryId = Number(cat);
      const ancestorState = nearestAncestorExplicitState("class", categoryId, kchId);
      if (value === "include") {
        if (ancestorState !== "include") includes.push({ type: "class", categoryId, kchId, classNo });
      } else if (value === "exclude" && ancestorState === "include") {
        excludes.push({ type: "class", categoryId, kchId, classNo });
      }
    }
    return { includes, excludes };
  }

  function defaultSearchFilters(keyword = ""): Filters {
    return {
      keyword,
      collegeIds: [],
      majorIds: [],
      teachingCollegeIds: [],
      gradeIds: [],
      courseCategoryIds: [],
      courseNatureIds: [],
      courseOwnershipIds: [],
      teachingModeIds: [],
      weekdayIds: [],
      periodIds: [],
      credits: [],
      classNames: [],
      recommended: [],
      hasCapacity: [],
      timeConflict: [],
      retake: [],
    };
  }

  function cloneSearchFilters(filters: Filters) {
    const cloned = defaultSearchFilters(filters?.keyword || "");
    for (const key of Object.keys(cloned) as (keyof Filters)[]) {
      if (key === "keyword") continue;
      cloned[key] = [...(filters?.[key] || [])];
    }
    return cloned;
  }

  function filterSubmitValue(item: FilterValue) {
    return item && typeof item === "object" ? item.value : item;
  }

  function filtersForSubmit(filters: Filters) {
    const normalized = defaultSearchFilters(filters?.keyword || "");
    for (const key of Object.keys(normalized) as (keyof Filters)[]) {
      if (key === "keyword") continue;
      normalized[key] = (filters?.[key] || []).map(filterSubmitValue).filter(Boolean);
    }
    return normalized;
  }

  function serializeTab(tab: Tab) {
    return {
      id: tab.id,
      title: tab.title,
      query: tab.query || "",
      localFilter: tab.localFilter || "",
      draftFilters: cloneSearchFilters(tab.draftFilters || defaultSearchFilters("")),
      appliedFilters: cloneSearchFilters(tab.appliedFilters || tab.draftFilters || defaultSearchFilters("")),
      appliedScope: tab.appliedScope || "all",
      expandedCategories: [...tab.expandedCategories],
      expandedCourses: [...tab.expandedCourses],
      scrollTop: tab.scrollTop || 0,
    };
  }

  function hydrateTab(raw: ReturnType<typeof serializeTab>) {
    const base = queryTabDefaults(raw?.id || `search-${state.nextCourseTabId++}`, {
      title: raw?.title || "查询",
      query: typeof raw?.query === "string" ? raw.query : "",
      localFilter: typeof raw?.localFilter === "string" ? raw.localFilter : "",
      draftFilters: cloneSearchFilters(raw?.draftFilters || defaultSearchFilters("")),
      appliedFilters: cloneSearchFilters(
        raw?.appliedFilters || raw?.draftFilters || defaultSearchFilters(""),
      ),
      appliedScope: raw?.appliedScope || "all",
      expandedCategories: new Set(raw?.expandedCategories || []),
      expandedCourses: new Set(raw?.expandedCourses || []),
      scrollTop: raw?.scrollTop || 0,
    });
    if (base.id === "default") base.title = "默认查询";
    return base;
  }

  function saveTabsState() {
    const payload = {
      activeCourseTabId: state.activeCourseTabId,
      nextCourseTabId: state.nextCourseTabId,
      courseTabs: state.courseTabs.map(serializeTab),
    };
    if (state.bootstrap?.activeAccountId) window.localStorage.setItem(tabsKey(), JSON.stringify(payload));
  }

  function restoreSavedTabs() {
    if (!state.bootstrap?.activeAccountId) return ensureDefaultTab();
    const legacy = "jwxt:course-tabs:v1";
    if (!window.localStorage.getItem(tabsKey()) && window.localStorage.getItem(legacy)) {
      window.localStorage.setItem(tabsKey(), window.localStorage.getItem(legacy)!);
      window.localStorage.removeItem(legacy);
    }
    const raw = window.localStorage.getItem(tabsKey());
    if (!raw) {
      ensureDefaultTab();
      return;
    }
    try {
      const payload = JSON.parse(raw);
      const tabs = Array.isArray(payload?.courseTabs) ? payload.courseTabs.map(hydrateTab) : [];
      state.courseTabs = tabs.length ? tabs : state.courseTabs;
      ensureDefaultTab();
      state.activeCourseTabId = state.courseTabs.some((tab) => tab.id === payload?.activeCourseTabId)
        ? payload.activeCourseTabId
        : "default";
      const numericIds = state.courseTabs
        .map((tab) => String(tab.id).match(/^search-(\d+)$/)?.[1])
        .filter(Boolean)
        .map((value) => Number(value));
      const inferredNextId = numericIds.length ? Math.max(...numericIds) + 1 : 1;
      state.nextCourseTabId = Math.max(Number(payload?.nextCourseTabId) || 1, inferredNextId);
    } catch {
      ensureDefaultTab();
    }
  }

  function ensureDefaultTab() {
    let tab = state.courseTabs.find((item) => item.id === "default");
    if (!tab) {
      const filters = defaultSearchFilters("");
      const majorId = state.categories.find((category) => category.zyhId)?.zyhId;
      if (majorId) filters.majorIds = [{ value: majorId, label: `专业 ${majorId}` }];
      tab = {
        id: "default",
        query: "",
        appliedScope: "all",
        type: "query",
        title: "默认查询",
        localFilter: "",
        draftFilters: cloneSearchFilters(filters),
        appliedFilters: cloneSearchFilters(filters),
        results: {},
        expandedCategories: new Set(),
        expandedCourses: new Set(),
        loadingCategories: new Set(),
        loadingCourses: new Set(),
        selection: { courses: {}, classes: {} },
        scrollTop: 0,
      };
      state.courseTabs.unshift(tab);
    }
    if (!tab.results) tab.results = {};
    if (!tab.draftFilters) {
      const filters = defaultSearchFilters("");
      const majorId = state.categories.find((category) => category.zyhId)?.zyhId;
      if (majorId) filters.majorIds = [{ value: majorId, label: `专业 ${majorId}` }];
      tab.draftFilters = cloneSearchFilters(filters);
    }
    if (!tab.appliedFilters) tab.appliedFilters = cloneSearchFilters(tab.draftFilters);
    if (!tab.expandedCategories) tab.expandedCategories = new Set();
    if (!tab.expandedCourses) tab.expandedCourses = new Set();
    if (!tab.loadingCategories) tab.loadingCategories = new Set();
    if (!tab.loadingCourses) tab.loadingCourses = new Set();
    if (!tab.selection) tab.selection = { courses: {}, classes: {} };
    if (typeof tab.scrollTop !== "number") tab.scrollTop = 0;
    if (typeof tab.localFilter !== "string") tab.localFilter = "";
    if (tab.id === "default") {
      const majorId = state.categories.find((category) => category.zyhId)?.zyhId;
      if (majorId && !tab.draftFilters.majorIds.length) {
        tab.draftFilters.majorIds = [{ value: majorId, label: `专业 ${majorId}` }];
      }
      if (majorId && !tab.appliedFilters.majorIds.length) {
        tab.appliedFilters.majorIds = [{ value: majorId, label: `专业 ${majorId}` }];
      }
    }
    tab.type = "query";
    tab.title = "默认查询";
    return tab;
  }

  function activeCourseTab() {
    ensureDefaultTab();
    return state.courseTabs.find((tab) => tab.id === state.activeCourseTabId) || state.courseTabs[0];
  }

  function queryTabDefaults(id: string, overrides: Partial<Tab> = {}): Tab {
    const filters = defaultSearchFilters(state.search.query);
    return {
      id,
      type: "query",
      title: "查询",
      query: state.search.query,
      scope: "all",
      localFilter: "",
      draftFilters: cloneSearchFilters(filters),
      appliedFilters: cloneSearchFilters(filters),
      appliedScope: "all",
      results: {},
      expandedCategories: new Set(),
      expandedCourses: new Set(),
      loadingCategories: new Set(),
      loadingCourses: new Set(),
      selection: { courses: {}, classes: {} },
      scrollTop: 0,
      ...overrides,
    };
  }

  function categoryEntity(categoryId: number) {
    return state.courseEntities.categories[categoryId];
  }

  function courseStore(categoryId: number) {
    if (!state.courseEntities.courses[categoryId]) state.courseEntities.courses[categoryId] = {};
    return state.courseEntities.courses[categoryId];
  }

  function classStore(categoryId: number) {
    if (!state.courseEntities.classes[categoryId]) state.courseEntities.classes[categoryId] = {};
    return state.courseEntities.classes[categoryId];
  }

  function classKeyFor(courseNo: string, item: Section) {
    const classNo = String(item.classNo || item.jxbh || item.jxbId || item.doJxbId || "");
    return `${courseNo}:${classNo || "unknown"}`;
  }

  function upsertCourse(categoryId: number, course: Entity, queryKey = "default") {
    const courseNo = String(course.courseNo || course.kchId || "");
    if (!courseNo) return null;
    const store = courseStore(categoryId);
    const existing = store[courseNo] || {
      categoryId,
      courseNo,
      kchId: courseNo,
      classIds: [],
      classesLoaded: false,
      sources: {},
    };
    store[courseNo] = {
      ...existing,
      ...course,
      categoryId,
      courseNo,
      kchId: courseNo,
      classIds: existing.classIds || [],
      classesLoaded: Boolean(existing.classesLoaded || course.classesLoaded),
      sources: {
        ...(existing.sources || {}),
        [queryKey]: { classCount: course.classCount, raw: course.raw || null },
      },
    };
    return store[courseNo];
  }

  function mergeCourses(categoryId: number, courses: Entity[], queryKey = "default") {
    const ids: string[] = [];
    for (const course of courses || []) {
      const entity = upsertCourse(categoryId, course, queryKey);
      if (!entity) continue;
      if (entity && !ids.includes(entity.courseNo)) ids.push(entity.courseNo);
      if (course?.classesLoaded) mergeClasses(categoryId, entity.courseNo, course.classes || []);
    }
    return ids;
  }

  function mergeClasses(categoryId: number, courseNo: string, classes: Section[]) {
    const store = classStore(categoryId);
    const course = courseStore(categoryId)[courseNo];
    const classIds = [];
    for (const item of classes || []) {
      const key = item.classKey || classKeyFor(courseNo, item);
      const classNo = String(item.classNo || key.split(":").slice(1).join(":") || "");
      store[key] = { ...store[key], ...item, categoryId, courseNo, classNo, classKey: key };
      classIds.push(key);
    }
    if (course) {
      course.classIds = classIds;
      course.classesLoaded = true;
    }
    return classIds.map((key) => store[key]).filter(Boolean);
  }

  function classEntities(categoryId: number, courseNo: string) {
    const course = courseStore(categoryId)[courseNo];
    const store = classStore(categoryId);
    return (course?.classIds || []).map((key) => store[key]).filter(Boolean);
  }

  function tabBucket(categoryId: number, tab = activeCourseTab()) {
    const bucket = tab?.results?.[categoryId] || emptyBucket;
    const courses = (bucket.courseIds || []).map((id) => courseStore(categoryId)[id]).filter(Boolean);
    return { ...bucket, courses };
  }

  function expandedCategories(tab = activeCourseTab()) {
    return tab.expandedCategories;
  }

  function expandedCourses(tab = activeCourseTab()) {
    return tab.expandedCourses;
  }

  function loadingCategories(tab = activeCourseTab()) {
    return tab.loadingCategories;
  }

  function loadingCourses(tab = activeCourseTab()) {
    return tab.loadingCourses;
  }

  function classBucket(categoryId: number, kchId: string) {
    const course = courseStore(categoryId)[kchId];
    if (!course?.classesLoaded) return undefined;
    return classEntities(categoryId, kchId);
  }

  function syncSearchScopeOptions() {
    for (const tab of state.courseTabs) {
      if (tab.type === "query") tab.scope = "all";
    }
  }

  const renderTree = createTreeRenderer({ state });

  function applyLocalSearch() {
    renderTree();
  }

  function createSearchTab() {
    const current = activeCourseTab();
    const number = state.nextCourseTabId++;
    const id = `search-${number}`;
    const tab = queryTabDefaults(id, {
      title: `查询${number}`,
      draftFilters: cloneSearchFilters(
        current?.draftFilters || current?.appliedFilters || defaultSearchFilters(state.search.query),
      ),
      appliedFilters: cloneSearchFilters(current?.appliedFilters || defaultSearchFilters(state.search.query)),
      scope: "all",
      appliedScope: "all",
    });
    state.courseTabs.push(tab);
    state.activeCourseTabId = id;
    saveTabsState();
    renderTree();
  }

  function closeCourseTab(tabId: string) {
    const tab = state.courseTabs.find((item) => item.id === tabId);
    if (!tab) return;
    const index = state.courseTabs.findIndex((item) => item.id === tabId);
    if (index < 0) return;
    state.courseTabs.splice(index, 1);
    if (state.activeCourseTabId === tabId) state.activeCourseTabId = "default";
    if (!state.courseTabs.length) ensureDefaultTab();
    saveTabsState();
    renderTree();
  }

  function activateCourseTab(tabId: string) {
    state.activeCourseTabId = tabId;
    saveTabsState();
    renderTree();
  }

  function updateSearchTabTitle(tab: Tab) {
    if (tab.id === "default") {
      tab.title = "默认查询";
      return;
    }
    const query = (tab.appliedFilters.keyword || "").trim();
    const firstFilter = Object.values(tab.appliedFilters)
      .flat()
      .find((item) => item && typeof item === "object" && item.label);
    tab.title = query || (typeof firstFilter === "object" && firstFilter.label) || "查询";
  }

  async function runSearchTab(tab = activeCourseTab(), reset = true) {
    if (!tab || tab.type !== "query") return;
    tab.draftFilters.keyword = tab.query;
    tab.appliedFilters = cloneSearchFilters(tab.draftFilters);
    tab.scope = "all";
    tab.appliedScope = "all";
    updateSearchTabTitle(tab);
    if (reset) {
      tab.results = {};
      tab.expandedCategories.clear();
      tab.expandedCourses.clear();
    }
    saveTabsState();
    renderTree();
  }

  async function loadSearchCategoryCourses(tab: Tab, categoryId: number, page = 1, refresh = false) {
    tab.loadingCategories.add(categoryId);
    try {
      renderTree();
      const filters = tab.appliedFilters;
      const data = await apiPost<CoursePage>("/api/courses/search", {
        categoryId,
        page,
        refresh,
        filters: filtersForSubmit(filters),
      });
      if (filters !== tab.appliedFilters) return;
      if (refresh) {
        for (const { kchId } of data.courses) {
          const course = courseStore(categoryId)[kchId];
          if (course) {
            course.classesLoaded = false;
            course.classIds = [];
          }
        }
      }
      const bucket = tab.results[categoryId] || {
        courseIds: [],
        hasMore: false,
        nextPage: 2,
        loaded: false,
        loadedPages: [],
      };
      const queryKey = JSON.stringify(filtersForSubmit(tab.appliedFilters));
      const newIds = mergeCourses(categoryId, data.courses || [], queryKey);
      const courseIds = [...bucket.courseIds];
      for (const id of newIds) if (!courseIds.includes(id)) courseIds.push(id);
      tab.results[categoryId] = {
        queryKey,
        courseIds,
        hasMore: data.hasMore,
        nextPage: data.nextPage,
        loaded: true,
        loadedPages: [...new Set([...(bucket.loadedPages || []), page])],
        count: data.count,
      };
    } finally {
      tab.loadingCategories.delete(categoryId);
      renderTree();
    }
  }

  async function loadFilterOptions(type: string, parent: { collegeId?: string } = {}, page = 1, query = "") {
    const parentKey = parent.collegeId ? `:${parent.collegeId}` : "";
    const queryKey = query ? `:${query}` : "";
    const key = `${type}${parentKey}${queryKey}`;
    if (page === 1 && state.filterOptions[key]?.loaded) return;
    if (state.loadingFilterOptions.has(key)) return;
    state.loadingFilterOptions.add(key);
    try {
      renderTree();
      const params = new URLSearchParams({ type, page: String(page) });
      if (parent.collegeId) params.set("college_id", parent.collegeId);
      if (query) params.set("q", query);
      const data = await apiGet<{ items: FilterOption[]; hasMore: boolean }>(
        `/api/course-filter-options?${params.toString()}`,
      );
      const existing = page > 1 ? state.filterOptions[key]?.items || [] : [];
      state.filterOptions[key] = {
        items: [...existing, ...(data.items || [])],
        loaded: true,
        page,
        hasMore: Boolean(data.hasMore),
      };
    } finally {
      state.loadingFilterOptions.delete(key);
      renderTree();
    }
  }

  function setFilterStatus() {
    return state.filters;
  }

  function runDisplayAction(action: string) {
    if (action === "toggle-conflict") state.filters.conflict = !state.filters.conflict;
    if (action === "toggle-credit") state.filters.credit = !state.filters.credit;
    if (action === "toggle-no-capacity") state.filters.noCapacity = !state.filters.noCapacity;
    if (action === "toggle-highlight-capacity")
      state.filters.highlightCapacity = !state.filters.highlightCapacity;
    if (action === "toggle-completed") {
      if (!state.academicStatus) {
        window.alert("请先加载学业情况，再淡化已修读课程。");
        return;
      }
      state.filters.completed = !state.filters.completed;
    }
    if (action) {
      setFilterStatus();
      renderTree();
    }
  }

  function runFeatureAction(action: string) {
    if (action === "export-courses") exportAllCourses().catch(getApp().showError);
    if (action === "refresh-categories") refreshCategories(true).catch(getApp().showError);
  }

  async function refreshCategoryCourses(categoryId: number) {
    const tab = activeCourseTab();
    tab.results[categoryId] = { courseIds: [], hasMore: false, nextPage: 1, loaded: false, loadedPages: [] };
    tab.expandedCourses.forEach((key) => {
      if (String(key).startsWith(`${categoryId}:`)) tab.expandedCourses.delete(key);
    });
    await loadSearchCategoryCourses(tab, categoryId, 1, true);
  }

  function toggleSidebar() {
    state.sidebarCollapsed = !state.sidebarCollapsed;
    document.body.classList.toggle("sidebar-collapsed", state.sidebarCollapsed);
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, state.sidebarCollapsed ? "1" : "0");
  }

  function switchTab(tab: string) {
    const app = getApp();
    state.activeTab = tab;
    if (tab === "academic" && !state.academicStatus && !state.academicLoading)
      app.academic.refreshAcademicStatus(false).catch(app.showError);
    if (tab === "schedule" && !state.schedule.loaded && !state.schedule.loading)
      app.schedule.loadState().catch(app.showError);
  }

  async function refreshCategories(force = false) {
    const data = await apiGet<{ items: Category[] }>(`/api/categories${force ? "?refresh=1" : ""}`);
    state.categories = data.items;
    for (const category of data.items || []) state.courseEntities.categories[category.id] = category;
    syncSearchScopeOptions();
    if (force) {
      state.courseEntities.courses = {};
      state.courseEntities.classes = {};
      for (const tab of state.courseTabs) {
        tab.results = {};
        tab.expandedCategories.clear();
        tab.expandedCourses.clear();
        tab.loadingCategories.clear();
        tab.loadingCourses.clear();
      }
    }
    renderTree();
  }

  function applyTreeState(tree: Tree) {
    if (!tree?.items) return;
    state.categories = tree.items.map((item) => ({
      order: item.order,
      id: item.id,
      name: item.name,
      kklxdm: item.kklxdm,
      xkkzId: item.xkkzId,
      grade: item.grade,
      zyhId: item.zyhId,
    }));
    const defaultTab = ensureDefaultTab();
    syncSearchScopeOptions();
    for (const category of tree.items) {
      state.courseEntities.categories[category.id] = {
        order: category.order,
        id: category.id,
        name: category.name,
        kklxdm: category.kklxdm,
        xkkzId: category.xkkzId,
        grade: category.grade,
        zyhId: category.zyhId,
      };
      const ids = mergeCourses(category.id, category.courses || [], "tree-state");
      defaultTab.results[category.id] = {
        courseIds: ids,
        hasMore: Boolean(category.hasMore),
        nextPage: category.nextPage || 1,
        loaded: Boolean(category.coursesLoaded),
        loadedPages: category.loadedPages || [],
      };
    }
  }

  async function syncTreeState() {
    const tree = await apiGet<Tree>("/api/tree/state");
    applyTreeState(tree);
    renderTree();
  }

  async function refreshTimetable(refresh = true) {
    const app = getApp();
    app.timetable.applyTimetable(await apiGet<Timetable>(`/api/timetable${refresh ? "?refresh=1" : ""}`));
    setFilterStatus();
  }

  async function exportAllCourses() {
    const data = await apiPost<{ exportedAt: string }>("/api/courses/export", {});
    downloadJson("jwxt-courses-" + data.exportedAt.replaceAll(":", "-") + ".json", data);
  }

  async function loadCourseClasses(categoryId: number, kchId: string, force = false) {
    const tab = activeCourseTab();
    const key = `${categoryId}:${kchId}`;
    tab.loadingCourses.add(key);
    try {
      renderTree();
      const refresh = force ? "&refresh=1" : "";
      const data = await apiGet<{ classes: Section[] }>(
        `/api/classes?category_id=${categoryId}&kch_id=${encodeURIComponent(kchId)}${refresh}`,
      );
      mergeClasses(categoryId, kchId, data.classes || []);
    } finally {
      tab.loadingCourses.delete(key);
      renderTree();
    }
  }

  function toggleCategory(categoryId: number) {
    const app = getApp();
    const tab = activeCourseTab();
    const expanded = expandedCategories(tab);
    if (expanded.has(categoryId)) {
      expanded.delete(categoryId);
      renderTree();
      return;
    }
    expanded.add(categoryId);
    if (!tabBucket(categoryId, tab).loaded) {
      loadSearchCategoryCourses(tab, categoryId, 1).catch(app.showError);
    } else renderTree();
  }

  function toggleCourse(categoryId: number, kchId: string) {
    const app = getApp();
    const tab = activeCourseTab();
    const key = `${categoryId}:${kchId}`;
    const expanded = expandedCourses(tab);
    if (expanded.has(key)) {
      expanded.delete(key);
      renderTree();
      return;
    }
    expanded.add(key);
    if (!classBucket(categoryId, kchId)) loadCourseClasses(categoryId, kchId).catch(app.showError);
    else renderTree();
  }

  function refreshCourseClasses(categoryId: number, kchId: string) {
    return loadCourseClasses(categoryId, kchId, true);
  }

  return {
    syncSearchScopeOptions,
    activeCourseTab,
    categoryBucket: tabBucket,
    visibleCourses: (tab: Tab, categoryId: number) => tabBucket(categoryId, tab).courses,
    categoryEntity,
    expandedCategories,
    expandedCourses,
    loadingCategories,
    loadingCourses,
    classBucket,
    applyLocalSearch,
    createSearchTab,
    closeCourseTab,
    activateCourseTab,
    runSearchTab,
    loadSearchCategoryCourses,
    loadFilterOptions,
    setFilterStatus,
    runDisplayAction,
    runFeatureAction,
    toggleSidebar,
    switchTab,
    refreshCategories,
    applyTreeState,
    saveTabsState,
    restoreSavedTabs,
    syncTreeState,
    refreshTimetable,
    loadCourseClasses,
    refreshCourseClasses,
    refreshCategoryCourses,
    renderTree,
    toggleCategory,
    toggleCourse,
    toggleCategorySelection,
    toggleCourseSelection,
    toggleClassSelection,
    selectionState,
    selectionDisplayState,
    effectiveSelection,
    clearTreeSelection,
    selectionStats,
    buildSelectionRule,
  };
}
