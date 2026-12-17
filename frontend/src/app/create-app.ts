import { connectEvents } from "./events";
import { courseExceedsCredit, state } from "./state";
import { applyStoredLayout, bindSplitters, constrainLayoutVars } from "../shared/layout";
import { showError } from "../shared/error";
import { createTimetableFeature } from "../features/timetable/timetable";
import { createAcademicFeature } from "../features/academic/academic";
import { createLogsFeature } from "../features/logs/logs";
import { createAuthFeature } from "../features/auth/auth";
import { createTreeFeature } from "../features/tree/tree";
import { createScheduleFeature } from "../features/schedule/schedule";

export function createApp() {
  const getApp = () => app;
  const deps = { state, getApp };
  function showAppError(error: unknown) {
    const issue = error as Error & { code?: string };
    if (issue?.code === "session_changed") {
      app.auth.loadBootstrap().catch(showError);
      return;
    }
    if (issue?.code === "session_expired") {
      state.auth.loginVisible = true;
      state.auth.loginStatus = issue.message;
    }
    if (issue?.code !== "cancelled") showError(error);
  }
  const app = {
    state,
    showError: showAppError,
    stateHelpers: { courseExceedsCredit },
    timetable: createTimetableFeature(deps),
    academic: createAcademicFeature({ state }),
    logs: createLogsFeature({ state }),
    auth: createAuthFeature(deps),
    schedule: createScheduleFeature(deps),
    tree: createTreeFeature(deps),
    start,
  };
  async function start() {
    applyStoredLayout();
    bindSplitters();
    app.tree.setFilterStatus();
    if (!state.bootstrap) await app.auth.loadBootstrap();
    constrainLayoutVars();
    connectEvents(app);
  }

  return app;
}
