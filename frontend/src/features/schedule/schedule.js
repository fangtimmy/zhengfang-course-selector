import { apiGet, apiPost } from "../../api/client.js";
import { state } from "../../app/state.js";

export function createScheduleFeature({ getApp }) {
  let rulesSeq = 0;

  function applyState(data) {
    if (!data) return;
    state.schedule.candidates = data.candidates || [];
    if (data.rules) state.schedule.rules = data.rules;
    if (data.catalogs) state.schedule.catalogs = data.catalogs;
    if (data.credit) state.schedule.credit = data.credit;
    state.schedule.latest = data.latestPlan || state.schedule.latest;
    state.schedule.loaded = true;
  }

  async function loadState() {
    state.schedule.loading = true;
    try {
      applyState(await apiGet("/api/schedule/state"));
    } finally {
      state.schedule.loading = false;
    }
  }

  async function addFromTimetable() {
    state.schedule.status = "正在导入当前课表…";
    try {
      const res = await apiPost("/api/schedule/candidates", { fromTimetable: true });
      applyState(res.state);
      const parts = [`导入 ${res.added} 门课程`];
      if (res.updated) parts.push(`已有 ${res.updated} 门`);
      if ((res.unresolved || []).length) parts.push(`${res.unresolved.length} 门无法确定大类`);
      state.schedule.status = parts.join(" · ");
      return res;
    } catch (error) {
      state.schedule.status = error.message || String(error);
      throw error;
    }
  }

  async function addFromSelection() {
    const selection = getApp().tree.buildSelectionRule();
    if (!selection.includes.length) throw new Error("课程树里还没有勾选任何课程或教学班");
    state.schedule.status = "正在加入勾选的课程…";
    try {
      const res = await apiPost("/api/schedule/candidates", { selection });
      applyState(res.state);
      state.schedule.status = `加入 ${res.added} 门课程`;
      return res;
    } catch (error) {
      state.schedule.status = error.message || String(error);
      throw error;
    }
  }

  async function removeCandidate(key) {
    applyState((await apiPost("/api/schedule/candidates/remove", { key })).state);
  }

  async function clearCandidates() {
    const res = await apiPost("/api/schedule/candidates/clear", {});
    applyState(res.state);
    state.schedule.plans = [];
    state.schedule.planMeta = null;
    state.schedule.status = "已清空候选课程";
  }

  async function updateCandidate(payload) {
    applyState((await apiPost("/api/schedule/candidates/update", payload)).state);
  }

  async function loadClasses() {
    state.schedule.loading = true;
    state.schedule.status = "正在拉取教学班…";
    let loaded = 0;
    const failed = [];
    try {
      for (let round = 0; round < 20; round += 1) {
        const res = await apiPost("/api/schedule/load", {});
        applyState(res.state);
        loaded += res.loaded || 0;
        failed.push(...(res.failed || []));
        if (!res.pending) break;
      }
      const parts = [`加载 ${loaded} 门课程的教学班`];
      if (failed.length) parts.push(`失败 ${failed.length} 门`);
      state.schedule.status = parts.join(" · ");
      return { loaded, failed };
    } catch (error) {
      state.schedule.status = error.message || String(error);
      throw error;
    } finally {
      state.schedule.loading = false;
    }
  }

  async function saveRules(rules) {
    const seq = ++rulesSeq;
    const res = await apiPost("/api/schedule/rules", { rules: rules || state.schedule.rules });
    if (seq === rulesSeq) state.schedule.rules = res.rules;
    return res.rules;
  }

  async function solve() {
    state.schedule.solving = true;
    state.schedule.status = "求解中…";
    try {
      const res = await apiPost("/api/schedule/solve", {
        rules: state.schedule.rules,
        diversify: true,
      });
      state.schedule.plans = res.plans || [];
      state.schedule.planMeta = res;
      state.schedule.selectedPlanIndex = 0;
      state.schedule.activeView = "plans";
      if (!res.totalFamilies) {
        state.schedule.status = res.infeasibleReason || "没有可行方案，请放宽规则或减少候选课程";
      } else {
        state.schedule.status = `共 ${res.totalSolutions}${res.truncated ? "+" : ""} 个可行解 · ${res.totalFamilies} 个方案族 · ${res.solveMs}ms`;
      }
      return res;
    } catch (error) {
      state.schedule.status = error.message || String(error);
      throw error;
    } finally {
      state.schedule.solving = false;
    }
  }

  async function execute(mode, index) {
    const planId = state.schedule.planMeta?.planId;
    if (!planId) throw new Error("请先求解");
    state.schedule.status = mode === "grab" ? "正在生成抢课任务…" : "正在按方案逐门选课…";
    const app = getApp();
    try {
      const res = await apiPost("/api/schedule/execute", {
        planId,
        index: index ?? state.schedule.selectedPlanIndex,
        mode,
      });
      if (mode === "select") {
        const results = res.results || [];
        const ok = results.filter((item) => item.ok).length;
        state.schedule.status = `选课完成: ${ok}/${results.length} 门成功`;
        state.schedule.execution = {
          mode: "select",
          message: `${ok}/${results.length} 门成功`,
          results,
        };
        if (res.timetable) {
          state.timetable = res.timetable;
          app.timetable.renderTimetable();
          app.timetable.renderTimetableDetailAll();
          app.tree.renderTree();
        }
      } else {
        state.schedule.status = `已生成抢课任务 ${res.task?.id || ""}`;
        state.schedule.execution = {
          mode: "grab",
          message: `${res.task?.id || ""} · 候选 ${res.task?.candidateCourseCount ?? 0} 门 / ${res.task?.candidateClassCount ?? 0} 班`,
          results: [],
        };
      }
      state.schedule.activeView = "execute";
      return res;
    } catch (error) {
      state.schedule.status = error.message || String(error);
      throw error;
    }
  }

  return {
    loadState,
    addFromTimetable,
    addFromSelection,
    removeCandidate,
    clearCandidates,
    updateCandidate,
    loadClasses,
    saveRules,
    solve,
    execute,
  };
}
