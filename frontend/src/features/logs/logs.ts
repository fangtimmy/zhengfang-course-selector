import type { Feature, LogEntry } from "../../app/types";
import { apiPostEmpty } from "../../api/client";

export const logTypes = { request: "请求", business: "业务", debug: "调试", system: "系统" };
const requests: Record<string, string> = {
  login_getPublicKey: "登录公钥",
  login_slogin: "验证登录",
  index_cxYhxxIndex: "账号信息",
  zzxkyzb_cxZzxkYzbIndex: "课程大类",
  zzxkyzb_cxZzxkYzbDisplay: "选课轮次",
  zzxkyzb_cxZzxkYzbPartDisplay: "课程分页",
  zzxkyzb_cxZzxkYzbChoosedDisplay: "已选课表",
  zzxkyzbjk_cxJxbWithKchZzxkYzb: "教学班",
  zzxkyzbjk_xkBcZyZzxkYzb: "选课",
  zzxkyzb_tuikBcZzxkYzb: "退课",
  xsxyqk_cxXsxyqkIndex: "学业情况",
  xsxyqk_cxJxzxjhxfyqKcxx: "学业课程",
  xsxyqk_cxJxzxjhxfyqFKcxx: "学业课程",
  xsxyqk_cxKczxAllIndex: "绩点明细",
  xskbcx_cxXskbcxIndex: "个人课表选项",
  xskbcx_cxXsgrkb: "个人课表",
  bjkbdy_cxBjkbdyIndex: "班级列表",
  bjkbdy_cxBjkbdyTjkbList: "匹配班级",
  bjkbdy_cxXnxqsfkz: "开放状态",
  bjkbdy_cxBjKb: "班级课表",
  common_cxKcJbxx: "学业课程详情",
  common_cxKcxxModel: "课程详情",
  common_cxJsxxModel: "教师详情",
  common_queryXyPaged: "学院列表",
  common_queryZyPaged: "专业列表",
  common_queryKkbmPaged: "开课部门",
  common_queryKclbListPaged: "课程类别",
  common_queryKcxzPaged: "课程性质",
  common_queryKcgsPaged: "课程归属",
  comm_cxJcsjList: "基础选项",
  common_querySkjcList: "上课节次",
  grid_cxCommonSelectList: "筛选选项",
};

export function requestLabel(item: LogEntry) {
  const action = item.path
    ?.split("/")
    .pop()
    ?.replace(/\.html$/, "");
  return action && Object.hasOwn(requests, action) ? requests[action] : action || item.message;
}

export function formatDuration(ms?: number) {
  if (ms == null) return "";
  return ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(2) + " s";
}

export function logEntryKey(item: LogEntry) {
  return item.requestId || "log-" + item.id;
}

export function createLogsFeature({ state }: Pick<Feature, "state">) {
  function renderLogs(items: LogEntry[]) {
    for (const item of items) upsertLogEntry(item);
  }

  function upsertLogEntry(item: LogEntry) {
    const key = logEntryKey(item);
    const index = state.logItems.findIndex((entry) => logEntryKey(entry) === key);
    if (index >= 0) {
      state.logItems[index] = item;
    } else {
      state.logItems.push(item);
      if (state.logItems.length > 600) state.logItems.shift();
    }
  }

  function formatLogDetailBlock(value: unknown) {
    return typeof value === "string" ? value : JSON.stringify(value, null, 2);
  }

  function openLogDetail(logKey: string) {
    state.logDetailKey = logKey;
  }

  function closeLogDetail() {
    state.logDetailKey = null;
  }

  function clearLogs() {
    return apiPostEmpty("/api/logs/clear").then(() => {
      closeLogDetail();
      state.logItems = [];
    });
  }

  return {
    renderLogs,
    openLogDetail,
    closeLogDetail,
    clearLogs,
    formatLogDetailBlock,
  };
}
