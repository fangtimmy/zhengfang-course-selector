import type { FilterValue } from "../app/types";
export { clsx as cx } from "clsx";
export function filterValue(item: FilterValue) {
  return item && typeof item === "object" ? item.value : item;
}

export function filterLabel(item: FilterValue) {
  if (item && typeof item === "object") return item.label || item.value;
  return item;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function formatWeekRanges(weeks: Iterable<number>) {
  const ordered = [...new Set(weeks)].sort((a, b) => a - b);
  const parts = [];
  let start = ordered[0];
  let end = ordered[0];
  for (const week of ordered.slice(1)) {
    if (week === end + 1) {
      end = week;
      continue;
    }
    parts.push(start === end ? `第${start}周` : `第${start}-${end}周`);
    start = week;
    end = week;
  }
  parts.push(start === end ? `第${start}周` : `第${start}-${end}周`);
  return parts.join(", ");
}

export function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function formatDebugJson(data: unknown) {
  try {
    return JSON.stringify(data, null, 2);
  } catch (error) {
    return String(data ?? "");
  }
}
