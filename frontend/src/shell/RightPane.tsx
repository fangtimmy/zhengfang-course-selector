import { useEffect, useRef } from "react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../app/app-context";
import { state } from "../app/state";

import { Button } from "../components/ui/button";
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from "../components/ui/select";

import { ScrollText, Trash2 } from "lucide-react";
import { PanelHeader } from "../components/Panel";
import { JobPanel } from "../features/jobs/JobPanel";
export function RightPane() {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const logListRef = useRef<HTMLDivElement>(null);
  const prevLogCount = useRef(0);

  const visibleItems =
    snap.logFilterType === "all"
      ? snap.logItems
      : snap.logItems.filter((item) => item.type === snap.logFilterType);
  useEffect(() => {
    if (visibleItems.length !== prevLogCount.current && logListRef.current) {
      logListRef.current.scrollTop = logListRef.current.scrollHeight;
    }
    prevLogCount.current = visibleItems.length;
  }, [visibleItems.length]);

  return (
    <aside className="right-pane min-h-0 overflow-hidden flex flex-col h-full bg-background max-lg:min-h-[320px] max-lg:border-t max-lg:border-border">
      <div className="log-shell">
        <PanelHeader title="日志" icon={ScrollText}>
          <div className="log-actions flex items-center gap-1">
            <Select
              id="log-filter-type"
              items={{ all: "全部", request: "请求", business: "业务", debug: "调试", system: "系统" }}
              value={snap.logFilterType}
              onValueChange={(v) => {
                if (v) state.logFilterType = v;
              }}
            >
              <SelectTrigger id="log-filter-type" aria-label="日志类型">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                <SelectItem value="all">全部</SelectItem>
                <SelectItem value="request">请求</SelectItem>
                <SelectItem value="business">业务</SelectItem>
                <SelectItem value="debug">调试</SelectItem>
                <SelectItem value="system">系统</SelectItem>
              </SelectPopup>
            </Select>
            <Button
              variant="ghost"
              size="sm"
              id="clear-logs"
              onClick={() => app.logs.clearLogs().catch(app.showError)}
            >
              <Trash2 aria-hidden="true" />
              清空
            </Button>
          </div>
        </PanelHeader>
        <div id="log-list" className="log-list" ref={logListRef}>
          {visibleItems.map((item, index) => (
            <button
              key={app.logs.logEntryKey(item)}
              type="button"
              className={`log-line is-${item.type || "business"} level-${item.level || "info"} is-clickable${item.phase === "start" ? " is-pending" : ""}`}
              data-log-key={app.logs.logEntryKey(item)}
              onClick={() => app.logs.openLogDetail(app.logs.logEntryKey(item))}
            >
              <span className="log-time text-muted-foreground/70 whitespace-nowrap">
                {app.logs.logTimestampText(item, index)}
              </span>
              <span className="log-type text-muted-foreground/70 text-[11px] whitespace-nowrap">
                {app.logs.logTypeLabel(item.type)}
              </span>
              <span className="log-message min-w-0 text-muted-foreground whitespace-pre-wrap break-all">
                {app.logs.describeLogEntry(item)}
              </span>
            </button>
          ))}
        </div>
      </div>
      <div
        id="activity-splitter"
        className="splitter splitter-horizontal relative z-[2] select-none touch-none bg-background flex-none w-1.5 cursor-row-resize"
        aria-hidden="true"
      ></div>
      <JobPanel />
    </aside>
  );
}
