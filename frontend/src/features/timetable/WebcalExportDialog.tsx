import { useEffect, useState } from "react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context";
import { state } from "../../app/state";
import { Button } from "../../components/ui/button";
import { Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogDescription } from "../../components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "../../components/ui/field";
import { Input } from "../../components/ui/input";
import { WEBCAL_START_DEFAULT, WEBCAL_START_KEY } from "../../shared/constants";

const endpoint = "/api/v1/timetable.ics?start=";

export function WebcalExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const [start, setStart] = useState(() => window.localStorage.getItem(WEBCAL_START_KEY) || WEBCAL_START_DEFAULT);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    window.localStorage.setItem(WEBCAL_START_KEY, start);
  }, [start]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function download() {
    setBusy(true);
    try {
      const sessionId = snap.bootstrap?.sessionId;
      const response = await fetch(endpoint + start, { headers: sessionId ? { "X-Session-Id": sessionId } : {} });
      if (!response.ok) {
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.error || "导出失败");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "timetable.ics";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      app.showError(error);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText("webcal://" + window.location.host + endpoint + start);
      setCopied(true);
    } catch (error) {
      app.showError(error);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup className="max-w-md" closeProps={{ "aria-label": "关闭" }}>
        <DialogHeader>
          <DialogTitle className="text-base">导出 WebCal</DialogTitle>
          <DialogDescription className="text-xs">
            课表数据里没有学期起始日期。请选择第 1 周的周一，导出的日历和订阅链接都按它换算每一周的日期。
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="py-2">
          <Field>
            <FieldLabel htmlFor="webcal-start">第1周周一</FieldLabel>
            <Input
              id="webcal-start"
              type="date"
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
            <FieldDescription>
              默认 {WEBCAL_START_DEFAULT}。下载的 .ics 可导入系统日历；订阅链接使用 webcal://，日历应用会定期刷新。
            </FieldDescription>
          </Field>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>关闭</DialogClose>
          <Button variant="outline" onClick={copy} disabled={!start}>
            {copied ? "已复制" : "复制订阅链接"}
          </Button>
          <Button onClick={download} loading={busy} disabled={!start}>
            下载 .ics
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
