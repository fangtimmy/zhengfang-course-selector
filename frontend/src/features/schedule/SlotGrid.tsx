import type { View, PlanItem } from "../../app/types";
import { WeekGrid } from "../../components/WeekGrid";
import { Button } from "../../components/ui/button";
import { cx } from "../../shared/utils";
import { statusLabels } from "./ExistingCourses";

export function SlotGrid({
  items,
  week,
  onInspect,
  changed,
}: {
  items: View<PlanItem[]>;
  week: number;
  onInspect: (item: View<PlanItem>) => void;
  changed: Set<string>;
}) {
  return (
    <WeekGrid
      items={items}
      week={week}
      merge
      renderCell={({ meetings, span }) =>
        meetings.length > 0 && (
          <div className="week-block">
            {meetings.map(({ item }) => (
              <Button
                variant="ghost"
                key={item.courseKey}
                data-color={item.color}
                className={cx("week-course", changed.has(item.courseKey) && "is-different")}
                onClick={() => onInspect(item)}
                title={[item.courseName, item.teacherName, item.sksj, item.location]
                  .filter(Boolean)
                  .join(" · ")}
              >
                <span>{item.courseName}</span>
                {span >= 2 && meetings.length === 1 && (
                  <small>
                    {item.fixed
                      ? statusLabels[item.currentStatus ?? "selected"] + "占用"
                      : item.teacherName || item.classLabel}
                  </small>
                )}
                {span >= 3 && meetings.length === 1 && item.location && <small>{item.location}</small>}
              </Button>
            ))}
          </div>
        )
      }
    />
  );
}
