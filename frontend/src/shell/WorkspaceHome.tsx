import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CalendarCheck,
  CalendarDays,
  Check,
  CircleAlert,
  Copy,
  FolderTree,
  GraduationCap,
  Wand2,
} from "lucide-react";
import { useAppContext } from "../app/app-context";
import { select } from "../features/query/query";
import { Button } from "../components/ui/button";
import { TabsPanel } from "../components/ui/tabs";

const groups = [
  {
    title: "教务功能",
    pages: [
      { id: "timetable", label: "课表", icon: CalendarDays },
      { id: "academic", label: "学业情况", icon: GraduationCap },
    ],
  },
  {
    title: "选课",
    pages: [
      { id: "tree", label: "课程树", icon: FolderTree },
      { id: "selected", label: "选课课表", icon: CalendarCheck },
      { id: "schedule", label: "自动排课", icon: Wand2 },
    ],
  },
];
export const pages = groups.flatMap((group) => group.pages).filter((page) => page.id !== "selected");

function AgentApi() {
  const [feedback, setFeedback] = useState("");
  const baseUrl = window.location.origin + "/api/v1";
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 2000);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(baseUrl);
      setFeedback("已复制");
    } catch {
      setFeedback("请手动复制");
    }
  }
  return (
    <section aria-labelledby="agent-heading" className="grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="agent-heading" className="text-sm font-medium">
          Agent 接口
        </h2>
        <span className="text-xs text-muted-foreground">与工作台共用当前账号</span>
      </div>
      <div className="flex items-center gap-2 rounded-lg border bg-background py-1 pr-1.5 pl-3">
        <code className="select-all min-w-0 flex-1 break-all text-xs font-mono">{baseUrl}</code>
        <Button
          variant="ghost"
          size="xs"
          className="copy-api"
          aria-label="复制 API 地址"
          title={feedback || "复制 API 地址"}
          onClick={copy}
        >
          {!feedback ? (
            <Copy />
          ) : feedback === "已复制" ? (
            <Check className="text-success-foreground" />
          ) : (
            <CircleAlert className="text-warning-foreground" />
          )}
          <span className="copy-label" aria-live="polite">
            {feedback || "复制"}
          </span>
        </Button>
      </div>
      <div className="flex gap-4 text-xs text-muted-foreground">
        <a
          className="inline-flex items-center gap-1 hover:text-foreground"
          href="/docs"
          target="_blank"
          rel="noreferrer"
        >
          交互文档
          <ArrowUpRight className="size-3.5" />
        </a>
        <a
          className="inline-flex items-center gap-1 hover:text-foreground"
          href="/openapi.json"
          target="_blank"
          rel="noreferrer"
        >
          OpenAPI JSON
          <ArrowUpRight className="size-3.5" />
        </a>
      </div>
    </section>
  );
}

export function WorkspaceHome() {
  const app = useAppContext();

  function openPage(id: string) {
    if (id === "selected") {
      const query = app.state.query;
      query.source = "selected";
      query.selected.week = 0;
      query.selected.list = false;
      if (!query.selected.current || query.selected.error) select(query.selected, { current: true });
      app.switchTab("timetable");
      return;
    }
    app.switchTab(id);
  }

  return (
    <TabsPanel value="home" className="min-h-0 flex overflow-auto p-4">
      <div className="m-auto grid w-full max-w-lg gap-6 py-3">
        {groups.map(({ title, pages }) => (
          <section key={title} className="grid gap-2" aria-label={title}>
            <h2 className="text-sm font-medium">{title}</h2>
            <div className="grid auto-cols-fr grid-flow-col gap-2">
              {pages.map(({ id, label, icon: Icon }) => (
                <Button
                  key={id}
                  variant="outline"
                  className="home-action min-h-14 min-w-0 gap-2 px-1"
                  onClick={() => openPage(id)}
                >
                  <Icon className="text-muted-foreground" />
                  {label}
                </Button>
              ))}
            </div>
          </section>
        ))}
        <AgentApi />
      </div>
    </TabsPanel>
  );
}
