import { createHash } from "node:crypto";
import { ApiError } from "./jobs";

type Slot = readonly [week: number, day: number, period: number];

export interface CalendarEntry {
  name: string;
  kchId?: string;
  doJxbId?: string;
  classNo?: string;
  teacherName?: string;
  location?: string;
  creditText?: string;
  slots?: readonly Slot[];
}

/** Asia/Shanghai local start and end of each period, index = period - 1. */
export const periodTimes: readonly (readonly [string, string])[] = [
  ["08:00", "08:45"],
  ["08:50", "09:35"],
  ["09:50", "10:35"],
  ["10:40", "11:25"],
  ["11:30", "12:15"],
  ["13:30", "14:15"],
  ["14:20", "15:05"],
  ["15:10", "15:55"],
  ["16:05", "16:50"],
  ["18:30", "19:15"],
  ["19:20", "20:05"],
  ["20:10", "20:55"],
  ["21:00", "21:45"],
];

const DAY = 86_400_000;
/** China Standard Time; Asia/Shanghai has no DST since 1991. */
const SHANGHAI = 8 * 3_600_000;
const encoder = new TextEncoder();

export function weekOneMonday(value: string | undefined): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value?.trim() ?? "");
  if (!match) throw new ApiError("请提供第 1 周周一的日期，格式 YYYY-MM-DD，例如 2027-02-22", "invalid_start");
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
    throw new ApiError("start 不是有效日期", "invalid_start");
  if (date.getUTCDay() !== 1) throw new ApiError("start 需为第 1 周周一的日期", "invalid_start");
  return time;
}

function minutesOfClock(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

/** UTC timestamp of a local Asia/Shanghai wall clock time. */
function instant(monday: number, week: number, day: number, minutes: number) {
  return monday + (week - 1) * 7 * DAY + (day - 1) * DAY + minutes * 60_000 - SHANGHAI;
}

function stamp(time: number) {
  return new Date(time).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function escapeText(value: string) {
  return value.replace(/[\\;,\n]/g, (char) => (char === "\n" ? "\\n" : "\\" + char)).replace(/\r/g, "");
}

/** Stable across platforms, runtimes and process restarts. */
export function shortHash(value: string, length = 16) {
  return createHash("sha256").update(value).digest("hex").slice(0, length);
}

/** RFC 5545 content lines are folded at 75 octets without splitting UTF-8. */
function fold(line: string) {
  const lines: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > 75) {
      lines.push(current);
      current = " " + char;
      octets = 1 + size;
    } else {
      current += char;
      octets += size;
    }
  }
  lines.push(current);
  return lines;
}

function weekLabel(weeks: readonly number[]) {
  const runs: [number, number][] = [];
  for (const week of weeks) {
    const last = runs.at(-1);
    if (last && week === last[1] + 1) last[1] = week;
    else runs.push([week, week]);
  }
  return runs.map(([from, to]) => (from === to ? String(from) : from + "-" + to)).join(",") + "周";
}

interface Meeting {
  day: number;
  weeks: number[];
  periods: number[];
}

function meetingsOf(entry: CalendarEntry): Meeting[] {
  // Split each day into contiguous runs before combining matching runs across weeks.
  const days = new Map<number, Map<number, Set<number>>>();
  for (const slot of entry.slots ?? []) {
    const [week, day, period] = slot;
    if (!Number.isInteger(week) || week < 1) continue;
    if (!Number.isInteger(day) || day < 1 || day > 7) continue;
    if (!Number.isInteger(period) || period < 1 || period > periodTimes.length) continue;
    let weekPeriods = days.get(day);
    if (!weekPeriods) days.set(day, (weekPeriods = new Map()));
    let periods = weekPeriods.get(week);
    if (!periods) weekPeriods.set(week, (periods = new Set()));
    periods.add(period);
  }
  const meetings = new Map<string, Meeting>();
  for (const [day, weekPeriods] of days) {
    for (const [week, periods] of weekPeriods) {
      const sorted = [...periods].sort((a, b) => a - b);
      // The same run can recur even when another class that day changes weeks.
      for (let i = 0; i < sorted.length; ) {
        const first = i++;
        while (i < sorted.length && sorted[i] === sorted[i - 1] + 1) i++;
        const key = [day, sorted[first], sorted[i - 1]].join(":");
        const meeting = meetings.get(key);
        if (meeting) meeting.weeks.push(week);
        else meetings.set(key, { day, weeks: [week], periods: sorted.slice(first, i) });
      }
    }
  }
  return [...meetings.values()].sort((a, b) => a.day - b.day || a.periods[0] - b.periods[0]);
}

function recurrence(weeks: readonly number[], start: number) {
  if (weeks.length < 2) return [];
  const first = weeks[0];
  const last = weeks.at(-1)!;
  const interval = weeks.every((week) => (week - first) % 2 === 0) ? 2 : 1;
  // COUNT includes the occurrences removed by EXDATE.
  const count = (last - first) / interval + 1;
  const rule = "RRULE:FREQ=WEEKLY" + (interval === 2 ? ";INTERVAL=2" : "") + ";COUNT=" + count;
  const lines = [rule];
  const scheduled = new Set(weeks);
  for (let week = first + interval; week < last; week += interval) {
    if (!scheduled.has(week)) lines.push("EXDATE:" + stamp(start + (week - first) * 7 * DAY));
  }
  return lines;
}

/**
 * iCloud returns 400 for events whose UID (also used as the resource name) exceeds 255 octets, and
 * some sources use a 256 character doJxbId. Keep the UID short, ASCII only and stable per meeting.
 */
function uidOf(student: string, entry: CalendarEntry, day: number, first: number, last: number) {
  const owner = student.replace(/[^A-Za-z0-9._-]/g, "") || "zf";
  const course = entry.doJxbId || entry.kchId || entry.name;
  const digest = shortHash([student, course, day, first, last].join("\u0000"));
  return [owner, day, first, last, digest].join("-") + "@timetable.zhengfang";
}

function event(entry: CalendarEntry, meeting: Meeting, monday: number, student: string, now: number) {
  const weeks = meeting.weeks.sort((a, b) => a - b);
  const day = meeting.day;
  const first = meeting.periods[0];
  const last = meeting.periods.at(-1)!;
  const start = instant(monday, weeks[0], day, minutesOfClock(periodTimes[first - 1][0]));
  const end = instant(monday, weeks[0], day, minutesOfClock(periodTimes[last - 1][1]));
  const description = [
    entry.teacherName && "教师：" + entry.teacherName,
    entry.classNo && "教学班：" + entry.classNo,
    "周次：" + weekLabel(weeks),
    entry.creditText && "学分：" + entry.creditText,
  ]
    .filter(Boolean)
    .join("\n");
  return [
    "BEGIN:VEVENT",
    "UID:" + uidOf(student, entry, day, first, last),
    "DTSTAMP:" + stamp(now),
    "DTSTART:" + stamp(start),
    "DTEND:" + stamp(end),
    ...recurrence(weeks, start),
    "SUMMARY:" + escapeText(entry.name),
    "LOCATION:" + escapeText(entry.location || ""),
    "DESCRIPTION:" + escapeText(description),
    "END:VEVENT",
  ];
}

export function buildCalendar(
  entries: readonly CalendarEntry[],
  options: { start: number; student?: string; now?: number },
) {
  const { start, student = "", now = Date.now() } = options;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//zhengfang-course-selector//WebCal//CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:正方教务课表",
    "X-WR-TIMEZONE:Asia/Shanghai",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const entry of entries)
    for (const meeting of meetingsOf(entry)) lines.push(...event(entry, meeting, start, student, now));
  lines.push("END:VCALENDAR");
  return lines.flatMap(fold).join("\r\n") + "\r\n";
}
