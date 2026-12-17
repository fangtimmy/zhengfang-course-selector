import { AddressSelect } from "../features/auth/AddressSelect";
import { TaskStatus } from "../features/jobs/JobPanel";
import { useSnapshot } from "valtio";
import { useAppContext } from "../app/app-context";
import { state } from "../app/state";
import { Button } from "../components/ui/button";
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from "../components/ui/select";
import { Tabs, TabsList, TabsTab } from "../components/ui/tabs";
import { WorkspaceTabs } from "../features/tree/WorkspaceTabs";
import { RightPane } from "./RightPane";
import {
  FolderTree,
  CalendarDays,
  GraduationCap,
  PanelRightClose,
  PanelRightOpen,
  Repeat,
  Wand2,
} from "lucide-react";

export function AppShell() {
  const app = useAppContext();
  const snap = useSnapshot(state);

  function accountLabel() {
    const studentNumber = snap.bootstrap?.studentNumber;
    return snap.bootstrap?.authenticated ? studentNumber || "已登录" : "未登录账号";
  }

  return (
    <div className="app-shell h-dvh overflow-hidden">
      <div className="main-layout h-dvh overflow-hidden">
        <main className="left-pane min-h-0 overflow-hidden flex flex-col h-full gap-0 p-0 bg-card border-r border-border">
          <Tabs
            className="flex-1 min-h-0"
            value={snap.activeTab}
            onValueChange={(v) => app.tree.switchTab(v)}
          >
            <div className="workspace-header grid grid-cols-[minmax(0,1fr)_auto] items-stretch min-h-[35px] bg-muted border-b border-border">
              <TabsList variant="underline" className="p-0">
                <TabsTab value="tree">
                  <FolderTree className="size-4" />
                  课程树
                </TabsTab>
                <TabsTab value="timetable">
                  <CalendarDays className="size-4" />
                  当前课表
                </TabsTab>
                <TabsTab value="academic">
                  <GraduationCap className="size-4" />
                  学业情况
                </TabsTab>
                <TabsTab value="schedule">
                  <Wand2 className="size-4" />
                  自动排课
                </TabsTab>
              </TabsList>
              <div className="workspace-controls flex items-center gap-1 py-[3px] px-1.5 max-lg:flex-wrap">
                {snap.sidebarCollapsed && <TaskStatus />}
                <AddressSelect workspace />
                <Select
                  id="account-action"
                  aria-label="账号操作"
                  onValueChange={(value) => {
                    if (value === "show-login") {
                      app.auth.setLoginBaseUrl(app.auth.getLoginBaseUrl());
                      state.auth.loginVisible = true;
                    }
                  }}
                >
                  <SelectTrigger id="account-action" className="max-w-[220px] min-h-[26px] text-[13px]">
                    <SelectValue>{accountLabel()}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="show-login">
                      <span className="flex items-center gap-2">
                        <Repeat className="size-4" />
                        <span className="truncate">切换账号</span>
                      </span>
                    </SelectItem>
                  </SelectPopup>
                </Select>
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
            {snap.timetable.stale && (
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
            <WorkspaceTabs />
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
