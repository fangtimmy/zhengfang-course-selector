import type { AppState, Section, Course } from "../../app/types";
export function normalizedSearchQuery(state: AppState, query = state.search.query) {
  return String(query || "")
    .trim()
    .toLowerCase();
}

export function textMatchesSearch(state: AppState, queryOrPart: string, ...parts: unknown[]) {
  const hasExplicitQuery = parts.length > 0;
  const query = normalizedSearchQuery(state, hasExplicitQuery ? queryOrPart : state.search.query);
  const values = hasExplicitQuery ? parts : [queryOrPart];
  if (!query) return true;
  return values.filter(Boolean).some((part) => String(part).toLowerCase().includes(query));
}

export function classMatchesSearch(state: AppState, item: Section, query = state.search.query) {
  return textMatchesSearch(
    state,
    query,
    item.classNo,
    item.teacherName,
    item.teacherTitle,
    item.teacherJghId,
    item.sksj,
    item.location,
    item.courseProperty,
  );
}

export function courseMatchesSearch(
  state: AppState,
  categoryId: number,
  course: Course,
  query = state.search.query,
) {
  if (
    !textMatchesSearch(state, query, course.courseName, course.kchId, course.creditText, course.classCount)
  ) {
    const classStore = state.courseEntities.classes[categoryId] || {};
    const entity = state.courseEntities.courses[categoryId]?.[course.kchId];
    const classItems = (entity?.classIds || []).map((key) => classStore[key]).filter(Boolean);
    return classItems.some((item) => classMatchesSearch(state, item, query));
  }
  return true;
}
