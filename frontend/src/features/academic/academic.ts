import type { Feature, AcademicNode, NodeCourses, AcademicCourse, Detail } from "../../app/types";
import { apiGet } from "../../api/client";
import { downloadJson } from "../../shared/utils";
import { academicFilterNatures, academicFilterTerms } from "./filters";

export function createAcademicFeature({ state }: Pick<Feature, "state">) {
  function setRawContentValue(value: string, language: string) {
    state.rawContentValue = value || "";
    state.rawContentMode = language;
  }

  function renderAcademicStatus() {
    state.academicVersion += 1;
  }

  function syncAcademicFilterOptions() {
    const nodes = state.academicStatus?.nodes || [];
    const nc = state.academicNodeCourses;
    if (
      state.academicFilters.suggestedTerm !== "all" &&
      !academicFilterTerms(nodes, nc).includes(state.academicFilters.suggestedTerm)
    ) {
      state.academicFilters.suggestedTerm = "all";
    }
    if (
      state.academicFilters.courseNature !== "all" &&
      !academicFilterNatures(nodes, nc).includes(state.academicFilters.courseNature)
    ) {
      state.academicFilters.courseNature = "all";
    }
  }

  function collectLeafCourses(nodes: AcademicNode[] = []) {
    const map: NodeCourses = {};
    (function walk(list: AcademicNode[]) {
      for (const n of list) {
        if (n.courses && n.courses.length) map[n.id] = n.courses;
        if (n.children) walk(n.children);
      }
    })(nodes || []);
    return map;
  }

  async function refreshAcademicStatus(force = false, full = false) {
    state.academicLoading = true;
    state.academicNodeCourses = {};
    renderAcademicStatus();
    try {
      const params = new URLSearchParams({ refresh: force ? "1" : "0", tree_only: full ? "0" : "1" });
      state.academicStatus = await apiGet("/api/academic-status?" + params);
      state.academicNodeCourses = collectLeafCourses(state.academicStatus?.nodes);
      syncAcademicFilterOptions();
    } finally {
      state.academicLoading = false;
    }
    renderAcademicStatus();
  }

  async function loadAcademicNodeCourses(nodeId: string, force = false) {
    if (!force && state.academicNodeCourses[nodeId]?.__loading) return;
    state.academicNodeCourses[nodeId] = Object.assign([] as AcademicCourse[], { __loading: true });
    renderAcademicStatus();
    try {
      const params = new URLSearchParams({ node_id: nodeId, refresh: force ? "1" : "0" });
      state.academicNodeCourses[nodeId] = await apiGet("/api/academic-node-courses?" + params);
    } catch {
      state.academicNodeCourses[nodeId] = Object.assign([] as AcademicCourse[], { __error: true });
    }
    renderAcademicStatus();
  }

  function showAcademicRawPage() {
    const raw = state.academicStatus?.rawHtml || "";
    state.rawModalTitle = "教务原始网页";
    state.rawPreviewVisible = true;
    state.rawPreviewSrcdoc = raw || "<div>暂无原始网页内容</div>";
    state.rawModalVisible = true;
    setRawContentValue(raw || "暂无原始网页内容", "html");
    switchAcademicRawTab("preview");
  }

  function showAcademicDetailJson() {
    const raw = state.academicStatus?.rawDetailJson || [];
    state.rawModalTitle = "学业明细原始 JSON";
    state.rawPreviewVisible = false;
    state.rawPreviewSrcdoc = "";
    state.rawModalVisible = true;
    setRawContentValue(JSON.stringify(raw, null, 2) || "[]", "json");
    switchAcademicRawTab("source");
  }

  function exportAcademicDataJson() {
    downloadJson(
      `academic-status-${new Date().toISOString().replaceAll(":", "-")}.json`,
      state.academicStatus || {},
    );
  }

  function switchAcademicRawTab(tab: string) {
    state.rawTab = tab;
  }

  function closeAcademicRawModal() {
    state.rawModalVisible = false;
  }

  async function loadAcademicGpaDetail() {
    state.academicGpaDetail = null;
    try {
      state.academicGpaDetail = await apiGet("/api/academic-gpa-detail");
    } catch {
      state.academicGpaDetail = [];
    }
  }

  async function loadAcademicCourseDetail(kchId: string) {
    if (!kchId) return;
    state.academicCourseDetail = { _loading: true };
    try {
      const res = await apiGet<Detail>(`/api/academic-course-detail?kch_id=${encodeURIComponent(kchId)}`);
      state.academicCourseDetail = res;
    } catch {
      state.academicCourseDetail = { _error: true };
    }
  }

  function closeAcademicCourseDetail() {
    state.academicCourseDetail = null;
  }

  async function reloadAcademicNodeCourses(nodeId: string) {
    delete state.academicNodeCourses[nodeId];
    renderAcademicStatus();
    await loadAcademicNodeCourses(nodeId, true);
  }

  function toggleAcademicNode(nodeId: string) {
    if (state.academicExpandedNodes.has(nodeId)) {
      state.academicExpandedNodes.delete(nodeId);
    } else {
      state.academicExpandedNodes.add(nodeId);
    }
    renderAcademicStatus();
  }

  return {
    renderAcademicStatus,
    toggleAcademicNode,
    refreshAcademicStatus,
    loadAcademicNodeCourses,
    reloadAcademicNodeCourses,
    showAcademicRawPage,
    showAcademicDetailJson,
    exportAcademicDataJson,
    switchAcademicRawTab,
    closeAcademicRawModal,
    loadAcademicGpaDetail,
    loadAcademicCourseDetail,
    closeAcademicCourseDetail,
  };
}
