import { useEffect, useState } from "react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import { Button } from "../../components/ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogDescription } from "../../components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { ICS_START_DEFAULT, ICS_START_KEY, maxJieci } from "../../shared/constants";
import type { Course, Source } from "../../../../server/client/course-query";
import { timetableRequest, type Form } from "../query/query";

type Format = "csv" | "ics";

export function TimetableExportDialog({ source, form, courses, onClose }: {
  source: Source;
  form: Form;
  courses: Course[];
  onClose: () => void;
}) {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const [start, setStart] = useState(() => window.localStorage.getItem(ICS_START_KEY) || ICS_START_DEFAULT);
  const [busy, setBusy] = useState<Format | null>(null);
  const scheduled = courses.filter((course) => course.meetings.some((meeting) =>
    meeting.weeks.length && meeting.periods.some((period) => period >= 1 && period <= maxJieci),
  )).length;
  const validStart = start && new Date(start).getUTCDay() === 1;

  useEffect(() => {
    if (validStart) window.localStorage.setItem(ICS_START_KEY, start);
  }, [start, validStart]);

  function exportUrl(format: Format) {
    const url = new URL("/api/v1/timetables/export", window.location.origin);
    const params = url.searchParams;
    for (const [key, value] of Object.entries(timetableRequest(source, form))) {
      if (typeof value === "string") params.set(key, value);
    }
    if (source === "academic") {
      params.set("status", form.status);
      params.set("semester", form.semester);
    }
    params.set("format", format);
    if (format === "ics") params.set("start", start);
    return url;
  }

  async function download(format: Format) {
    setBusy(format);
    try {
      const sessionId = snap.bootstrap?.sessionId;
      const response = await fetch(exportUrl(format), { headers: sessionId ? { "X-Session-Id": sessionId } : {} });
      if (!response.ok) {
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.error || "导出失败");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "timetable." + format;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      app.showError(error);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup className="max-w-md" closeProps={{ "aria-label": "关闭" }}>
        <DialogHeader>
          <DialogTitle className="text-base">导出课表</DialogTitle>
          <DialogDescription className="text-xs">
            课程明细包含 {courses.length} 门课。
            {scheduled > 0 ? "日历包含其中已排课的 " + scheduled + " 门。" : "当前课程缺少周次或节次，可下载课程明细。"}
          </DialogDescription>
        </DialogHeader>
        {scheduled > 0 && (
          <DialogPanel className="py-2">
            <Field>
              <FieldLabel htmlFor="ics-start">第 1 周周一</FieldLabel>
              <Input
                id="ics-start"
                type="date"
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
              <FieldDescription>
                {validStart ? "日历会以这一天为第 1 周周一生成本学期日程。" : "请选择开学第一周的周一。"}
              </FieldDescription>
            </Field>
          </DialogPanel>
        )}
        <DialogFooter>
          <Button variant={scheduled ? "outline" : "default"} onClick={() => download("csv")} loading={busy === "csv"} disabled={!!busy}>
            下载 CSV
          </Button>
          {scheduled > 0 && (
            <Button onClick={() => download("ics")} loading={busy === "ics"} disabled={!validStart || !!busy}>
              下载 .ics
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
