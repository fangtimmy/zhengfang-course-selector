import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { useSnapshot } from "valtio";
import { ScrollText, Trash2 } from "lucide-react";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import { Button } from "../../components/ui/button";
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from "../../components/ui/select";
import { PanelHeader } from "../../components/Panel";
import type { LogEntry } from "../../app/types";
import { logEntryKey, logTypes, formatDuration } from "./logs";

const filters = { all: "全部", ...logTypes };

const LogRow = memo(function LogRow({ item }: { item: LogEntry }) {
  const app = useAppContext();
  const request = item.type === "request";
  const pending = item.phase === "start";
  const failed = item.level === "error" || (request && !pending && (!item.status || item.status >= 400));
  const tone = failed ? "error" : pending ? "pending" : item.level;
  const path = item.path || item.message;
  const split = Math.max(0, path.lastIndexOf("/"));
  const hint = request ? [item.method, path].filter(Boolean).join(" ") : item.message;
  const status = pending ? "等待中" : item.status || "失败";
  return (
    <button
      type="button"
      className="log-line"
      data-tone={tone}
      data-type={item.type}
      data-log-key={logEntryKey(item)}
      title={hint}
      onClick={() => app.logs.openLogDetail(logEntryKey(item))}
    >
      <time>{item.timestamp}</time>
      {request ? (
        <>
          <span className="log-method" data-method={item.method}>
            {item.method}
          </span>
          <code className="log-path">
            <span className="log-dir">{path.slice(0, split)}</span>
            <span className="log-endpoint">{path.slice(split)}</span>
          </code>
          <span className="log-status">{status}</span>
          <span className="log-duration">{formatDuration(item.ms)}</span>
        </>
      ) : (
        <>
          <span className="log-message">{item.message}</span>
          <span className="log-kind">{logTypes[item.type]}</span>
        </>
      )}
    </button>
  );
});

export function LogPanel() {
  const app = useAppContext();
  const { logItems, logFilterType } = useSnapshot(state);
  const list = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const visible = logFilterType === "all" ? logItems : logItems.filter((item) => item.type === logFilterType);
  const last = visible.at(-1)?.id;
  function scrollToLatest() {
    if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }
  useLayoutEffect(() => {
    if (last === undefined) follow.current = true;
    scrollToLatest();
  }, [last, logFilterType]);
  useEffect(() => {
    const observer = new ResizeObserver(scrollToLatest);
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, []);
  return (
    <section className="log-shell">
      <PanelHeader title="日志" icon={ScrollText}>
        <div className="flex items-center gap-1">
          <Select<keyof typeof filters>
            items={filters}
            value={logFilterType}
            onValueChange={(value) => {
              if (value) {
                follow.current = true;
                state.logFilterType = value;
              }
            }}
          >
            <SelectTrigger id="log-filter-type" size="sm" className="w-auto min-w-0" aria-label="日志类型">
              <SelectValue />
            </SelectTrigger>
            <SelectPopup>
              {Object.entries(filters).map(([value, label]) => (
                <SelectItem value={value} key={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          <Button
            variant="ghost"
            size="icon-xs"
            id="clear-logs"
            title="清空日志"
            aria-label="清空日志"
            disabled={!logItems.length}
            onClick={() => app.logs.clearLogs().catch(app.showError)}
          >
            <Trash2 />
          </Button>
        </div>
      </PanelHeader>
      <div
        id="log-list"
        className="log-list"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 12;
        }}
      >
        {visible.length ? (
          visible.map((item) => <LogRow key={logEntryKey(item)} item={item} />)
        ) : (
          <div className="panel-empty">暂无{logFilterType === "all" ? "" : filters[logFilterType]}日志</div>
        )}
      </div>
    </section>
  );
}
