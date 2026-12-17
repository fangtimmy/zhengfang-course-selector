import { useSnapshot } from "valtio";
import { state } from "../../app/state.js";
import { Badge } from "../../components/ui/badge";
import { Tabs, TabsList, TabsPanel, TabsTab } from "../../components/ui/tabs";
import { CandidateTab } from "./CandidateTab.jsx";
import { ExecuteTab } from "./ExecuteTab.jsx";
import { PlansTab } from "./PlansTab.jsx";
import { RulesTab } from "./RulesTab.jsx";

export function ScheduleView() {
  const snap = useSnapshot(state);
  const schedule = snap.schedule;
  const view = schedule.activeView || "candidates";
  const plans = schedule.plans || [];
  const candidates = schedule.candidates || [];
  const allRules = schedule.rules?.rules || [];
  const enabledRules = allRules.filter((rule) => rule.enabled).length;

  return (
    <div className="schedule-view flex h-full min-h-0 flex-col overflow-hidden">
      <Tabs
        className="flex min-h-0 flex-1 flex-col"
        value={view}
        onValueChange={(value) => {
          state.schedule.activeView = value;
        }}
      >
        <TabsList className="border-b border-border bg-card px-2" variant="underline">
          <TabsTab value="candidates">候选课程<Badge size="sm" variant="secondary">{candidates.length}</Badge></TabsTab>
          <TabsTab value="rules">规则<Badge size="sm" variant="secondary">{enabledRules}/{allRules.length}</Badge></TabsTab>
          <TabsTab value="plans">方案<Badge size="sm" variant="secondary">{plans.length}</Badge></TabsTab>
          <TabsTab value="execute">执行</TabsTab>
        </TabsList>
        <TabsPanel className="min-h-0 flex-1 overflow-hidden" value="candidates">
          <CandidateTab />
        </TabsPanel>
        <TabsPanel className="flex min-h-0 flex-1 flex-col overflow-hidden" value="rules">
          <RulesTab />
        </TabsPanel>
        <TabsPanel className="min-h-0 flex-1 overflow-hidden" value="plans">
          <PlansTab />
        </TabsPanel>
        <TabsPanel className="min-h-0 flex-1 overflow-hidden" value="execute">
          <ExecuteTab />
        </TabsPanel>
      </Tabs>
    </div>
  );
}
