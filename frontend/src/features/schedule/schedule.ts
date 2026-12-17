import type { View, Feature, ScheduleState, Ranking, Result } from "../../app/types";
import { apiGet, apiPost } from "../../api/client";
import { state } from "../../app/state";

export function goTo(view: string) {
  state.schedule.activeView = view;
}

export function createScheduleFeature({ getApp }: Feature) {
  const schedule = state.schedule;

  function clearPlans() {
    schedule.plans = [];
    schedule.planMeta = null;
    schedule.selectedPlanIndex = 0;
  }

  function applyState(data: ScheduleState) {
    schedule.candidates = data.candidates;
    schedule.rules = data.rules;
    schedule.catalogs = data.catalogs;
    schedule.credit = data.credit;
    schedule.loaded = true;
  }

  async function loadState() {
    schedule.loading = true;
    try {
      applyState(await apiGet("/api/schedule/state"));
    } finally {
      schedule.loading = false;
    }
  }

  async function changeCandidates(action: string, payload: unknown, message = "") {
    schedule.loading = true;
    schedule.status = message;
    try {
      const result = await apiPost<Result<"add">>("/api/schedule/candidates" + action, payload);
      clearPlans();
      applyState(result.state);
      schedule.status = "";
      return result;
    } catch (error) {
      schedule.status = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      schedule.loading = false;
    }
  }

  async function addFromTimetable(statuses: string[]) {
    const result = await changeCandidates("", { fromTimetable: true, statuses }, "正在导入当前课表…");
    const parts = [`导入 ${result.added} 门课程`];
    if (result.updated) parts.push(`已有 ${result.updated} 门`);
    if (result.unresolved?.length) {
      parts.push(`无法确定所属大类：${result.unresolved.map((item) => item.courseName).join("、")}`);
    }
    schedule.status = parts.join(" · ");
    return result;
  }

  async function addFromSelection() {
    const tree = getApp().tree;
    const selection = tree.buildSelectionRule();
    const includes = [];
    for (const entry of selection.includes) {
      const { categoryId, kchId } = entry;
      const excluded = selection.excludes.filter(
        (item) => item.categoryId === categoryId && item.kchId === kchId,
      );
      if (!excluded.length || entry.type !== "course") {
        includes.push(entry);
        continue;
      }
      const classes = tree.classBucket(categoryId, kchId);
      if (!classes) throw new Error("请先展开课程树中排除了部分教学班的课程");
      for (const item of classes) {
        if (excluded.some((other) => other.classNo === item.classNo)) continue;
        includes.push({ categoryId, kchId, type: "class", classNo: item.classNo });
      }
    }
    if (!includes.length) throw new Error("请先在课程树勾选课程或教学班");
    const result = await changeCandidates("", { selection: { includes } }, "正在加入勾选的课程…");
    schedule.status = `新增 ${result.added} 门课程，更新 ${result.updated} 门`;
    return result;
  }

  async function loadClasses(refresh = false) {
    schedule.loading = true;
    schedule.status = refresh ? "正在刷新教学班…" : "正在加载教学班…";
    try {
      const result = await apiPost<Result<"load">>("/api/schedule/load", { refresh });
      clearPlans();
      applyState(result.state);
      const failures = result.failed.map(({ key, error }) => {
        const name = result.state.candidates.find((item) => item.key === key)?.courseName;
        return `${name || key}：${error}`;
      });
      const empty = result.state.candidates.filter((item) => item.classesLoaded && !item.classCount);
      if (empty.length) failures.push("暂无教学班 · " + empty.map((item) => item.courseName).join("、"));
      schedule.status = failures.join(" · ") || `已加载 ${result.loaded} 门课程的教学班`;
      return result;
    } catch (error) {
      schedule.status = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      schedule.loading = false;
    }
  }

  async function saveRules(rules: View<ScheduleState["rules"]>) {
    schedule.loading = true;
    try {
      const result = await apiPost<Result<"save">>("/api/schedule/rules", {
        rules,
        planId: schedule.planMeta?.planId,
      });
      schedule.rules = result.rules;
      if (result.ranking) applyPlans(result.ranking);
      else clearPlans();
    } finally {
      schedule.loading = false;
    }
  }

  function applyPlans(result: Ranking) {
    clearPlans();
    schedule.plans = result.plans;
    schedule.planMeta = result;
  }

  async function solve() {
    schedule.solving = true;
    try {
      if (schedule.candidates.some((item) => !item.classesLoaded)) {
        await loadClasses();
        if (schedule.candidates.some((item) => !item.classesLoaded)) {
          schedule.activeView = "candidates";
          return;
        }
      }
      const result = await apiPost<Ranking>("/api/schedule/solve", { rules: schedule.rules });
      applyPlans(result);
      schedule.activeView = "plans";
    } finally {
      schedule.solving = false;
    }
  }

  async function loadMorePlans() {
    if (!schedule.planMeta) return;
    const { planId, totalFamilies } = schedule.planMeta;
    const offset = schedule.plans.length;
    if (offset >= totalFamilies || schedule.loading) return;
    schedule.loading = true;
    try {
      const query = new URLSearchParams({ planId, offset: String(offset) });
      const page = await apiGet<Result<"page">>("/api/schedule/plans?" + query);
      if (page.planId === schedule.planMeta?.planId && offset === schedule.plans.length) {
        schedule.plans.push(...page.plans);
      }
    } finally {
      schedule.loading = false;
    }
  }

  return {
    clearPlans,
    loadState,
    addFromTimetable,
    addFromSelection,
    removeCandidate: (key: string) => changeCandidates("/remove", { key }),
    clearCandidates: () => changeCandidates("/clear", {}),
    updateCandidate: (payload: {
      key: string;
      required?: boolean;
      credits?: number;
      pinnedClassNos?: string[];
    }) => changeCandidates("/update", payload),
    loadClasses,
    saveRules,
    solve,
    loadMorePlans,
  };
}
