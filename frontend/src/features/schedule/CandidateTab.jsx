import { useState } from "react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context.jsx";
import { state } from "../../app/state.js";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Checkbox } from "../../components/ui/checkbox";
import { Spinner } from "../../components/ui/spinner";
import { cx } from "../../shared/utils.js";
import { ChevronDown, ChevronRight, Eraser, Import, ListPlus, RefreshCw, Trash2 } from "lucide-react";

function ClassList({ candidate }) {
  const app = useAppContext();
  const pinned = new Set(candidate.pinnedClassNos || []);
  return (
    <div className="flex flex-col gap-0.5 py-1 ps-6">
      {(candidate.classes || []).map((cls) => {
        const classNo = String(cls.classNo || "");
        return (
          <div
            key={classNo || cls.jxbId}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded px-1 py-0.5 text-[11px] hover:bg-accent/40"
          >
            <Checkbox
              aria-label={`锁定教学班 ${classNo}`}
              checked={pinned.has(classNo)}
              onCheckedChange={() => {
                const next = new Set(pinned);
                if (next.has(classNo)) next.delete(classNo);
                else next.add(classNo);
                app.schedule.updateCandidate({ key: candidate.key, pinnedClassNos: [...next] }).catch(app.showError);
              }}
            />
            <div className="min-w-0">
              <span className="font-medium">{classNo || "无班号"}</span>
              <span className="text-muted-foreground"> · {cls.teacherName || "未标注教师"}</span>
              <div className="truncate text-muted-foreground">{cls.sksj || "无固定时段"}</div>
            </div>
            <span className={cx("whitespace-nowrap text-muted-foreground", cls.capacity != null && Number(cls.capacity) - Number(cls.selectedCount) <= 0 && "text-destructive")}>
              {cls.selectedCount ?? "-"}/{cls.capacity ?? "-"}
            </span>
          </div>
        );
      })}
      {!(candidate.classes || []).length ? (
        <div className="py-1 text-[11px] text-muted-foreground">还没有教学班数据，先点「拉取教学班」。</div>
      ) : null}
    </div>
  );
}

function CandidateRow({ candidate }) {
  const app = useAppContext();
  const [expanded, setExpanded] = useState(false);
  const pinned = candidate.pinnedClassNos || [];

  return (
    <div className="border-b border-border/40 px-2 py-1 last:border-b-0">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto_auto] items-center gap-2 text-[12px]">
        <Checkbox
          aria-label={`${candidate.courseName} 必须选上`}
          checked={Boolean(candidate.required)}
          onCheckedChange={(checked) =>
            app.schedule.updateCandidate({ key: candidate.key, required: Boolean(checked) }).catch(app.showError)
          }
        />
        <Button
          className="min-w-0 justify-start gap-1 px-0"
          variant="ghost"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          <span className="truncate">{candidate.courseName}</span>
          <span className="shrink-0 text-muted-foreground">· {candidate.kchId}</span>
        </Button>
        <span className="whitespace-nowrap text-muted-foreground">{candidate.credits} 学分</span>
        <Badge size="sm" variant={candidate.classesLoaded ? "secondary" : "outline"}>
          {candidate.classesLoaded ? `${candidate.classCount} 班` : "未加载"}
        </Badge>
        <span className="flex items-center gap-1 whitespace-nowrap text-[11px]">
          {candidate.currentClassNo ? <Badge size="sm" variant="info">当前 {candidate.currentClassNo}</Badge> : null}
          {pinned.length ? <Badge size="sm" variant="warning">锁定 {pinned.join("/")}</Badge> : null}
          {candidate.stale ? <Badge size="sm" variant="warning">数据偏旧</Badge> : null}
        </span>
        <Button
          aria-label={`移除 ${candidate.courseName}`}
          size="icon-xs"
          variant="ghost"
          onClick={() => app.schedule.removeCandidate(candidate.key).catch(app.showError)}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      {expanded ? <ClassList candidate={candidate} /> : null}
    </div>
  );
}

export function CandidateTab() {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const schedule = snap.schedule;
  const candidates = schedule.candidates || [];
  const unloaded = candidates.filter((candidate) => !candidate.classesLoaded).length;
  const classCount = candidates.reduce((total, candidate) => total + (candidate.classCount || 0), 0);
  const credits = candidates.reduce((total, candidate) => total + Number(candidate.credits || 0), 0);
  const pinned = candidates.filter((candidate) => (candidate.pinnedClassNos || []).length).length;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2">
      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="outline" onClick={() => app.schedule.addFromTimetable().catch(app.showError)}>
          <Import aria-hidden="true" />导入当前课表
        </Button>
        <Button size="sm" variant="outline" onClick={() => app.schedule.addFromSelection().catch(app.showError)}>
          <ListPlus aria-hidden="true" />加入课程树勾选
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={schedule.loading || !unloaded}
          onClick={() => app.schedule.loadClasses().catch(app.showError)}
        >
          {schedule.loading ? <Spinner /> : <RefreshCw aria-hidden="true" />}
          拉取教学班{unloaded ? `(${unloaded})` : ""}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!candidates.length}
          onClick={() => app.schedule.clearCandidates().catch(app.showError)}
        >
          <Eraser aria-hidden="true" />清空
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground">
        <Badge size="sm" variant="outline">候选 {candidates.length} 门</Badge>
        <Badge size="sm" variant="outline">已加载 {candidates.length - unloaded} 门</Badge>
        <Badge size="sm" variant="outline">教学班 {classCount} 个</Badge>
        <Badge size="sm" variant="outline">合计 {Math.round(credits * 10) / 10} 学分</Badge>
        {pinned ? <Badge size="sm" variant="warning">锁定 {pinned} 门</Badge> : null}
      </div>

      {!candidates.length ? (
        <div className="rounded-lg border border-dashed border-border px-3 py-6 text-[12px] text-muted-foreground">
          还没有候选课程。可以「导入当前课表」，或者在课程树里勾选课程 / 教学班后点「加入课程树勾选」。
          勾选教学班会锁定那个班，勾选课程则允许在它的所有教学班里挑。
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
          {candidates.map((candidate) => (
            <CandidateRow key={candidate.key} candidate={candidate} />
          ))}
        </div>
      )}

      <div className="text-[11px] text-muted-foreground">
        取消勾选 = 这门课可以放弃（会进入背包模式，方案数会明显变多）；展开课程可以锁定某个教学班。
      </div>
    </div>
  );
}
