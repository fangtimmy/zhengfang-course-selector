import { LogPanel } from "../features/logs/LogPanel";
import { JobPanel } from "../features/jobs/JobPanel";

export function RightPane() {
  return (
    <aside className="right-pane min-h-0 overflow-hidden flex flex-col h-full bg-background max-[960px]:border-t max-[960px]:border-border">
      <LogPanel />
      <div
        id="activity-splitter"
        className="splitter splitter-horizontal relative z-[2] select-none touch-none bg-background flex-none h-1.5 cursor-row-resize"
        aria-hidden="true"
      ></div>
      <JobPanel />
    </aside>
  );
}
