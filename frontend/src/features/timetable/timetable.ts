import type { View, Feature, Entry, Timetable, Section, Course, Detail } from "../../app/types";
import { apiGet, apiPost } from "../../api/client";
import { isSelectedClass } from "../../app/state";

export function createTimetableFeature({ state, getApp }: Feature) {
  function entriesForCell(day: number, jieci: number) {
    const items = [];
    for (const entry of state.timetable.entries) {
      for (const [week, slotDay, slotJieci] of entry.slots || []) {
        if (slotDay === day && slotJieci === jieci) items.push({ week, entry });
      }
    }
    return items;
  }

  function renderTimetable() {
    state.timetableVersion += 1;
  }

  function renderTimetableDetailAll() {
    state.selectedCell = null;
    renderTimetable();
  }

  function renderTimetableCellDetail(day: number, jieci: number) {
    state.selectedCell = { day, jieci };
    renderTimetable();
  }

  function showCourseDetail(entry: View<Entry>) {
    state.modalClass = { entry };
  }

  function applyTimetable(table: Timetable) {
    state.timetable = table;
    renderTimetableDetailAll();
    getApp().tree.renderTree();
  }

  async function change(
    action: "choose" | "withdraw",
    payload: { categoryId?: number; kchId: string; doJxbId: string },
  ) {
    if (state.enrolling) return;
    if (state.timetable.stale) throw new Error("请先刷新课表确认上次提交结果");
    state.enrolling = true;
    try {
      const result = await apiPost<{ timetable: Timetable }>("/api/" + action, payload);
      if (state.timetable.updatedAt !== result.timetable.updatedAt) applyTimetable(result.timetable);
      if (result.timetable.stale) getApp().showError(new Error("提交成功，课表同步失败，请手动刷新课表"));
    } finally {
      state.enrolling = false;
    }
  }
  function withdrawSelectedEntry(entry: Pick<Entry, "kchId" | "doJxbId">) {
    return change("withdraw", { kchId: entry.kchId, doJxbId: entry.doJxbId });
  }
  function chooseOrWithdrawClass(categoryId: number, item: View<Section>) {
    if (isSelectedClass(item)) return withdrawSelectedEntry(item);
    return change("choose", { categoryId, kchId: item.kchId, doJxbId: item.doJxbId });
  }

  function openClassModal(categoryId: number, course: Course, item: Section) {
    state.modalClass = { categoryId, course, item };
    state.courseDetail = null;
    state.teacherDetail = null;
  }

  function openCourseModal(categoryId: number, course: Course) {
    state.modalClass = { categoryId, course };
    state.courseDetail = null;
    state.teacherDetail = null;
  }

  async function loadCourseDetail(kchId: string) {
    if (!kchId || state.courseDetail) return;
    state.courseDetail = { _loading: true };
    try {
      const res = await apiGet<{ detail: Detail }>(`/api/course-detail?kch_id=${encodeURIComponent(kchId)}`);
      state.courseDetail = res.detail || {};
    } catch {
      state.courseDetail = {};
    }
  }

  async function loadTeacherDetail(jghId: string, kchId: string) {
    if (!jghId || !kchId || state.teacherDetail) return;
    state.teacherDetail = { _loading: true };
    try {
      const res = await apiGet<{ detail: Detail }>(
        `/api/teacher-detail?jgh_id=${encodeURIComponent(jghId)}&kch_id=${encodeURIComponent(kchId)}`,
      );
      state.teacherDetail = res.detail || {};
    } catch {
      state.teacherDetail = {};
    }
  }

  function closeClassModal() {
    state.modalClass = null;
    state.courseDetail = null;
    state.teacherDetail = null;
  }

  async function executeModalAction() {
    const app = getApp();
    if (!state.modalClass) return;
    if (state.modalClass.entry) {
      await withdrawSelectedEntry(state.modalClass.entry);
      closeClassModal();
      return;
    }
    const { categoryId, course, item } = state.modalClass;
    if (!item || !course || categoryId == null) return;
    try {
      await chooseOrWithdrawClass(categoryId, item);
      closeClassModal();
    } catch (error) {
      app.showError(error);
    }
  }

  return {
    applyTimetable,
    renderTimetable,
    renderTimetableDetailAll,
    renderTimetableCellDetail,
    entriesForCell,
    showCourseDetail,
    withdrawSelectedEntry,
    chooseOrWithdrawClass,
    openClassModal,
    openCourseModal,
    closeClassModal,
    executeModalAction,
    loadCourseDetail,
    loadTeacherDetail,
  };
}
