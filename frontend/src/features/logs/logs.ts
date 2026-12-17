import type { Feature, LogEntry } from "../../app/types";

import { apiPostEmpty } from "../../api/client";

export function createLogsFeature({ state }: Pick<Feature, "state">) {
  function renderLogs(items: LogEntry[]) {
    for (const item of items) {
      upsertLogEntry(item);
      state.logSince = Math.max(state.logSince, item.id);
    }
  }

  function logEntryKey(item: LogEntry) {
    return item.requestId || `log-${item.id}`;
  }

  function describeLogEntry(item: LogEntry) {
    if (item.type === "request") {
      if (item.phase === "start") return `${item.method || "HTTP"} ${item.path || ""} (...)`;
      const status = item.status ?? "ERR";
      const cost = item.ms ?? 0;
      return `${item.method || "HTTP"} ${item.path || ""} (${status}, ${cost}ms)`;
    }
    return item.message;
  }

  function logTypeLabel(type: LogEntry["type"]) {
    const labels = {
      request: "REQ",
      business: "BUS",
      debug: "DBG",
      system: "SYS",
    };
    return labels[type] || "LOG";
  }

  function logTypeText(type: LogEntry["type"]) {
    const labels = {
      request: "请求",
      business: "业务",
      debug: "调试",
      system: "系统",
    };
    return labels[type] || "日志";
  }

  function visibleLogItems() {
    if (state.logFilterType === "all") return state.logItems;
    return state.logItems.filter((item) => item.type === state.logFilterType);
  }

  function logTimestampText(item: LogEntry, index: number) {
    const items = visibleLogItems();
    if (index <= 0) return `[${item.timestamp}]`;
    return items[index - 1]?.timestamp === item.timestamp ? "" : `[${item.timestamp}]`;
  }

  function upsertLogEntry(item: LogEntry) {
    const key = logEntryKey(item);
    const existing = state.logEntries.get(key);
    const merged = { ...existing, ...item };
    state.logEntries.set(key, merged);
    const index = state.logItems.findIndex((entry) => logEntryKey(entry) === key);
    if (index >= 0) {
      state.logItems[index] = merged;
    } else {
      state.logItems.push(merged);
      if (state.logItems.length > 600) {
        const removed = state.logItems.shift();
        if (removed) state.logEntries.delete(logEntryKey(removed));
      }
    }
  }

  function formatLogDetailBlock(value: unknown) {
    return typeof value === "string" ? value : JSON.stringify(value, null, 2);
  }

  function openLogDetail(logKey: string) {
    const entry = state.logEntries.get(logKey);
    if (!entry) return;
    state.logDetailKey = logKey;
  }

  function closeLogDetail() {
    state.logDetailKey = null;
  }

  function clearLogs() {
    return apiPostEmpty("/api/logs/clear").then(() => {
      state.logSince = 0;
      state.logItems = [];
      state.logEntries.clear();
    });
  }

  return {
    renderLogs,
    openLogDetail,
    closeLogDetail,
    clearLogs,
    describeLogEntry,
    formatLogDetailBlock,
    logEntryKey,
    logTypeLabel,
    logTypeText,
    visibleLogItems,
    logTimestampText,
  };
}
