import { useMemo } from "react";
import { cx } from "../../shared/utils.js";

export const WEEKDAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
export const PERIODS = Array.from({ length: 13 }, (_, index) => index + 1);

export function SlotGrid({ items }) {
  const cells = useMemo(() => {
    const map = new Map();
    (items || []).forEach((item, index) => {
      for (const slot of item.slots || []) {
        const key = `${slot[1]}-${slot[2]}`;
        const bucket = map.get(key) || [];
        if (!bucket.includes(index)) bucket.push(index);
        map.set(key, bucket);
      }
    });
    return map;
  }, [items]);

  return (
    <div className="inline-grid shrink-0 grid-cols-[auto_repeat(7,22px)] gap-px text-[10px] leading-none">
      <div />
      {WEEKDAY_LABELS.map((label) => (
        <div key={label} className="pb-0.5 text-center text-muted-foreground">
          {label.replace("周", "")}
        </div>
      ))}
      {PERIODS.map((period) => (
        <PeriodRow key={period} cells={cells} period={period} />
      ))}
    </div>
  );
}

function PeriodRow({ period, cells }) {
  return (
    <>
      <div className="pr-1 text-right text-muted-foreground">{period}</div>
      {WEEKDAY_LABELS.map((label, index) => {
        const occupants = cells.get(`${index + 1}-${period}`) || [];
        return (
          <div
            key={`${label}-${period}`}
            className={cx(
              "h-[13px] rounded-[2px] border border-transparent",
              occupants.length ? "bg-primary/70" : "bg-muted/40"
            )}
            title={occupants.length ? `第 ${occupants.map((value) => value + 1).join("、")} 门课` : ""}
          >
            {occupants.length > 1 ? (
              <span className="block text-center text-[8px] text-primary-foreground">{occupants.length}</span>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
