import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "./ui/select";

export function WeekSelect({
  week,
  max,
  onChange,
  counts,
  allWeeksLabel = "全学期",
}: {
  week: number;
  max: number;
  allWeeksLabel?: string;
  counts?: { week: number; count: number }[];
  onChange: (week: number) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="上一周"
        id={counts ? "week-prev" : undefined}
        disabled={week <= 0}
        onClick={() => onChange(week - 1)}
      >
        <ChevronLeft />
      </Button>
      <Select value={week} onValueChange={(value) => onChange(value ?? 0)}>
        <SelectTrigger
          variant={counts ? "ghost" : "default"}
          size="sm"
          className="w-auto min-w-24"
          aria-label="查看周次"
        >
          <SelectValue>{(value) => (value ? `第 ${value} 周` : allWeeksLabel)}</SelectValue>
        </SelectTrigger>
        <SelectPopup>
          <SelectItem value={0}>{allWeeksLabel}</SelectItem>
          {Array.from({ length: max }, (_, i) => (
            <SelectItem key={i} value={i + 1}>
              第 {i + 1} 周{" "}
              {counts && <span className="ml-4 text-muted-foreground">{counts[i].count} 门</span>}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="下一周"
        id={counts ? "week-next" : undefined}
        disabled={week >= max}
        onClick={() => onChange(week + 1)}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}
