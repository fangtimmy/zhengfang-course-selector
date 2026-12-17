import { courseExceedsCredit, state } from "./state.js";
import { applyStoredLayout, bindSplitters, constrainLayoutVars } from "../shared/layout.js";
import { showError } from "../shared/error.js";
import { createActivityFeature } from "../features/activity/activity.js";
import { createTimetableFeature } from "../features/timetable/timetable.js";
import { createAcademicFeature } from "../features/academic/academic.js";
import { createLogsFeature } from "../features/logs/logs.js";
import { createGrabFeature } from "../features/grab/grab.js";
import { createAuthFeature } from "../features/auth/auth.js";
import { createTreeFeature } from "../features/tree/tree.js";
import { createScheduleFeature } from "../features/schedule/schedule.js";

export function createApp() {
  const app = {
    state,
    showError: (error) => {
      // 会话过期时正方只返回登录页，前端必须主动回到登录界面并告知原因。
      if (error?.code === "session_expired") {
        state.auth.loginVisible = true;
        state.auth.loginStatus = error.message || "教务会话已过期，请重新登录";
      }
      showError(error);
    },
    stateHelpers: { courseExceedsCredit },
  };
  const getApp = () => app;

  app.activity = createActivityFeature({ state, getApp });
  app.timetable = createTimetableFeature({ state, getApp });
  app.academic = createAcademicFeature({ state });
  app.logs = createLogsFeature({ state });
  app.grab = createGrabFeature({ state, getApp });
  app.auth = createAuthFeature({ state, getApp });
  app.schedule = createScheduleFeature({ state, getApp });
  app.tree = createTreeFeature({ state, getApp, helpers: app.stateHelpers });

  app.start = async () => {
    applyStoredLayout();
    bindSplitters();
    app.tree.setFilterStatus();
    app.activity.renderActivities();
    if (!state.bootstrap) await app.auth.loadBootstrap();
    app.auth.updateAuthStatus();
    constrainLayoutVars();
    app.logs.connectLogStream();
    app.grab.connectEventStream();
  };

  return app;
}
