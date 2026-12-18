import type { View, PlanItem } from "../../app/types";
import { WeekGrid } from "../../components/WeekGrid";
import { WeekCourse } from "../../components/WeekCourse";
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
              <WeekCourse
                key={item.courseKey}
                color={item.color}
                name={item.courseName}
                changed={changed.has(item.courseKey)}
                onInspect={() => onInspect(item)}
                title={[item.courseName, item.teacherName, item.sksj, item.location]
                  .filter(Boolean)
                  .join(" · ")}
                details={
                  meetings.length === 1
                    ? [
                        span >= 2 &&
                          (item.fixed
                            ? statusLabels[item.currentStatus ?? "selected"] + "占用"
                            : item.teacherName || item.classLabel),
                        span >= 3 && item.location,
                      ]
                    : []
                }
              />
            ))}
          </div>
        )
      }
    />
  );
}
