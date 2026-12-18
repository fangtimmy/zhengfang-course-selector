import { AddressSelect } from "../features/auth/AddressSelect";
import { TaskStatus } from "../features/jobs/JobPanel";
import { useSnapshot } from "valtio";
import { useAppContext } from "../app/app-context";
import { state } from "../app/state";
import { Button } from "../components/ui/button";
import { AccountMenu } from "../features/auth/Accounts";
import { Tabs, TabsList, TabsTab } from "../components/ui/tabs";
import { TimetableQuery } from "../features/query/TimetableQuery";
import { WorkspaceTabs } from "../features/tree/WorkspaceTabs";
import { RightPane } from "./RightPane";
import {
  FolderTree,
  LayoutGrid,
  CalendarSearch,
  RefreshCw,
  CalendarDays,
  GraduationCap,
  PanelRightClose,
  PanelRightOpen,
  Wand2,
} from "lucide-react";

const pages = [
  { id: "query", label: "课表查询", icon: CalendarSearch },
  { id: "academic", label: "学业情况", icon: GraduationCap },
  { id: "tree", label: "课程树", icon: FolderTree },
  { id: "timetable", label: "已选课表", icon: CalendarDays },
  { id: "schedule", label: "自动排课", icon: Wand2 },
];

function Workspace() {
  const app = useAppContext();
  const { activeTab, enrollment } = useSnapshot(state);
  if (activeTab === "home")
    return (
      <div className="flex flex-1 items-center justify-center overflow-auto p-4">
        <nav aria-label="教务功能" className="grid w-full max-w-lg grid-cols-6 gap-2">
          {pages.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              variant="outline"
              className={
                id === "academic" || id === "query"
                  ? "col-span-3 min-h-16 gap-3"
                  : "col-span-2 min-h-12 gap-2"
              }
              onClick={() => app.switchTab(id)}
            >
              <Icon className="text-muted-foreground" />
              {label}
            </Button>
          ))}
        </nav>
      </div>
    );
  if (activeTab === "query") return <TimetableQuery key={state.bootstrap?.sessionId} />;
  if (activeTab !== "academic" && (enrollment.loading || enrollment.error))
    return (
      <div
        role="status"
        className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground"
      >
        {enrollment.loading ? "正在加载选课数据…" : enrollment.error}
        {!enrollment.loading && (
          <Button size="sm" variant="outline" onClick={app.openEnrollment}>
            <RefreshCw />
            重新加载
          </Button>
        )}
      </div>
    );
  return <WorkspaceTabs />;
}

export function AppShell() {
  const app = useAppContext();
  const snap = useSnapshot(state);

  return (
    <div className="app-shell h-dvh overflow-hidden">
      <div className="main-layout h-dvh overflow-hidden">
        <main className="left-pane min-h-0 overflow-hidden flex flex-col h-full gap-0 p-0 bg-card border-r border-border">
          <Tabs className="flex-1 min-h-0" value={snap.activeTab} onValueChange={app.switchTab}>
            <div
              data-home={snap.activeTab === "home" || undefined}
              className="workspace-header grid grid-cols-[minmax(0,1fr)_auto] items-stretch min-h-[35px] bg-muted border-b border-border"
            >
              <TabsList variant="underline" className="p-0" aria-label="教务功能">
                <TabsTab value="home" aria-label="工作台" title="工作台">
                  <LayoutGrid />
                  {snap.activeTab === "home" && "工作台"}
                </TabsTab>
                {snap.activeTab !== "home" &&
                  pages.map(({ id, label, icon: Icon }) => (
                    <TabsTab key={id} value={id}>
                      <Icon />
                      {label}
                    </TabsTab>
                  ))}
              </TabsList>
              <div className="workspace-controls flex items-center gap-1 py-[3px] px-1.5 max-lg:flex-wrap">
                {snap.sidebarCollapsed && <TaskStatus />}
                <AddressSelect workspace />
                <AccountMenu />
                <Button
                  variant="ghost"
                  id="toggle-sidebar"
                  className="min-w-7 min-h-[26px] py-0.5 px-[7px]"
                  title="折叠侧栏"
                  onClick={app.tree.toggleSidebar}
                >
                  {snap.sidebarCollapsed ? (
                    <PanelRightOpen className="size-4" />
                  ) : (
                    <PanelRightClose className="size-4" />
                  )}
                </Button>
              </div>
            </div>
            {snap.timetable.stale && ["tree", "timetable", "schedule"].includes(snap.activeTab) && (
              <div role="alert" className="flex items-center gap-2 px-3 py-1 text-xs text-warning-foreground">
                上次提交后，课表状态待确认。
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => app.tree.refreshTimetable().catch(app.showError)}
                >
                  刷新课表
                </Button>
              </div>
            )}
            <Workspace />
          </Tabs>
        </main>

        <div
          id="main-splitter"
          className="splitter splitter-vertical relative z-[2] select-none touch-none bg-background cursor-col-resize max-lg:hidden"
          aria-hidden="true"
        ></div>

        <RightPane />
      </div>
    </div>
  );
}
