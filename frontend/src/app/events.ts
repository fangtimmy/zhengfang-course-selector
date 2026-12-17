import { tasks } from "../api/tasks";
import type { Job, LogEntry } from "../../../shared/jobs";
import { state } from "./state";
import type { App, Timetable } from "./types";
import { isActive } from "../../../shared/jobs";

export function connectEvents(app: App) {
  const source = new EventSource("/api/v1/events");
  source.onopen = () => {
    tasks.connected = true;
  };
  source.onerror = () => {
    tasks.connected = false;
  };
  source.addEventListener("snapshot", (event) => {
    const data: { jobs: Job[]; logs: LogEntry[]; sessionId: string; timetable?: Timetable } = JSON.parse(
      event.data,
    );
    if (data.sessionId !== state.bootstrap?.sessionId) reset(data.sessionId);
    else if (
      data.timetable &&
      (data.timetable.updatedAt !== state.timetable.updatedAt ||
        data.timetable.stale !== state.timetable.stale)
    ) {
      app.timetable.applyTimetable(data.timetable);
      invalidate();
    }
    tasks.items = data.jobs;
    state.logItems = [];
    state.logEntries.clear();
    app.logs.renderLogs(data.logs);
  });
  source.addEventListener("log", (event) => app.logs.renderLogs([JSON.parse(event.data)]));
  source.addEventListener("job", (event) => {
    const job: Job = JSON.parse(event.data);
    const rest = tasks.items.filter((j) => j.id !== job.id);
    tasks.items = [job, ...rest.filter(isActive), ...rest.filter((j) => !isActive(j)).slice(0, 40)];
  });
  source.addEventListener("session", (event) => {
    const { expired, sessionId } = JSON.parse(event.data);
    reset(sessionId, expired);
  });
  function reset(sessionId: string, expired = false) {
    if (state.bootstrap?.sessionId === sessionId) return;
    state.timetable = {
      entries: [],
      selectedCourseIds: [],
      selectedClassIds: [],
      selectedDoJxbIds: [],
      maxCredit: 32,
      currentCredit: 0,
      updatedAt: 0,
      stale: false,
    };
    state.activeTab = "tree";
    tasks.items = tasks.items.filter(isActive);
    state.logItems = [];
    state.logEntries.clear();
    state.academicStatus = null;
    state.modalClass = null;
    state.academicGpaDetail = null;
    state.academicCourseDetail = null;
    state.rawModalVisible = false;
    state.filterPicker = null;
    state.courseTabs = [];
    state.activeCourseTabId = "default";
    state.categories = [];
    state.schedule.candidates = [];
    state.academicNodeCourses = {};
    state.filterOptions = {};
    state.courseEntities = { categories: {}, courses: {}, classes: {} };
    state.schedule.loaded = false;
    app.schedule.clearPlans();
    if (!state.auth.pending) app.auth.loadBootstrap().catch(app.showError);
    if (expired) {
      state.auth.loginVisible = true;
      state.auth.loginStatus = "教务会话已过期，请重新登录";
    }
  }
  const invalidate = () => {
    app.schedule.clearPlans();
    state.schedule.loaded = false;
    if (state.activeTab === "schedule") app.schedule.loadState().catch(app.showError);
  };
  source.addEventListener("invalidate", invalidate);
  source.addEventListener("timetable", (event) => {
    app.timetable.applyTimetable(JSON.parse(event.data));
    invalidate();
  });
  return () => source.close();
}
