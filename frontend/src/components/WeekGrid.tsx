import { useMemo, type ReactNode } from "react";
import { weekdayNames, maxJieci } from "../shared/constants";

type Scheduled = { slots: readonly (readonly [number, number, number])[] };
export type Meeting<T> = { item: T; weeks: number[] };
type Cell<T> = { day: number; period: number; span: number; meetings: Meeting<T>[]; otherWeek: boolean };

function buildRows<T extends Scheduled>(
  items: readonly T[],
  week: number,
  showOtherWeeks: boolean,
  merge: boolean,
  periods: number,
) {
  const rows = Array.from({ length: periods }, (_, period) =>
    weekdayNames.map((_, day): Cell<T> => ({
      day: day + 1,
      period: period + 1,
      span: 1,
      meetings: [],
      otherWeek: false,
    })),
  );
  for (const item of items) {
    for (const [w, d, p] of item.slots) {
      const cell = rows[p - 1]?.[d - 1];
      if (!cell) continue;
      const previous = cell.meetings.at(-1);
      if (previous?.item === item) previous.weeks.push(w);
      else cell.meetings.push({ item, weeks: [w] });
    }
  }
  for (const day of weekdayNames.keys()) {
    let previous: Cell<T> | undefined;
    for (const row of rows) {
      const cell = row[day];
      const current = week ? cell.meetings.filter((entry) => entry.weeks.includes(week)) : cell.meetings;
      cell.otherWeek = showOtherWeeks && !current.length && !!cell.meetings.length;
      if (!cell.otherWeek) cell.meetings = current;
      if (week === 0 && cell.meetings.length > 1) {
        cell.meetings.sort((a, b) => Math.min(...a.weeks) - Math.min(...b.weeks));
      }
      if (
        merge &&
        previous &&
        cell.meetings.length &&
        previous.meetings.length === cell.meetings.length &&
        previous.otherWeek === cell.otherWeek &&
        cell.meetings.every((entry, i) => {
          const above = previous?.meetings[i];
          return (
            entry.item === above?.item &&
            entry.weeks.length === above.weeks.length &&
            entry.weeks.every((w, idx) => w === above.weeks[idx])
          );
        })
      ) {
        previous.span++;
        cell.span = 0;
      } else previous = cell;
    }
  }
  return rows;
}

export function WeekGrid<T extends Scheduled>({
  items,
  week,
  showOtherWeeks = false,
  merge = false,
  periods = maxJieci,
  renderCell,
}: {
  items: readonly T[];
  week: number;
  showOtherWeeks?: boolean;
  merge?: boolean;
  periods?: number;
  renderCell: (cell: Cell<T>) => ReactNode;
}) {
  const rows = useMemo(
    () => buildRows(items, week, showOtherWeeks, merge, periods),
    [items, week, showOtherWeeks, merge, periods],
  );
  // Allocate extra width only to days that have parallel courses.
  const dayWidths = weekdayNames.map((_, day) => {
    const lanes = week ? 1 : Math.max(...rows.map((row) => row[day].meetings.length));
    return Math.max(74, lanes * 44 + 4);
  });
  const minWidth = dayWidths.reduce((total, width) => total + width, 36);
  return (
    <table
      className="week-grid"
      style={{ minWidth }}
      data-all-weeks={week === 0 || undefined}
      aria-label={week ? `第 ${week} 周课表` : "全学期课表"}
    >
      <thead>
        <tr>
          <th scope="col">节次</th>
          {weekdayNames.map((day, index) => (
            <th key={day} scope="col" style={{ width: dayWidths[index] }}>
              {day}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            <th scope="row">{i + 1}</th>
            {row.map(
              (cell) =>
                cell.span > 0 && (
                  <td key={cell.day} rowSpan={cell.span} data-day={cell.day}>
                    {renderCell(cell)}
                  </td>
                ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
