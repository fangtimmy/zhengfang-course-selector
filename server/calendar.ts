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
  for (const week of [...new Set(weeks)].sort((a, b) => a - b)) {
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
  // Only weeks where a period is really scheduled may appear in an event, so weeks
  // are grouped by the exact set of periods they contain before splitting runs.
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
  const meetings: Meeting[] = [];
  for (const [day, weekPeriods] of days) {
    const groups = new Map<string, { periods: number[]; weeks: number[] }>();
    for (const [week, periods] of weekPeriods) {
      const sorted = [...periods].sort((a, b) => a - b);
      const key = sorted.join(",");
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { periods: sorted, weeks: [] }));
      group.weeks.push(week);
    }
    for (const group of groups.values()) {
      let run = [group.periods[0]];
      for (const period of group.periods.slice(1)) {
        if (period === run.at(-1)! + 1) run.push(period);
        else {
          meetings.push({ day, weeks: group.weeks, periods: run });
          run = [period];
        }
      }
      meetings.push({ day, weeks: group.weeks, periods: run });
    }
  }
  return meetings.sort((a, b) => a.day - b.day || a.periods[0] - b.periods[0]);
}

function event(entry: CalendarEntry, meeting: Meeting, monday: number, student: string, now: number) {
  const weeks = [...new Set(meeting.weeks)].sort((a, b) => a - b);
  const first = meeting.periods[0];
  const last = meeting.periods.at(-1)!;
  const start = instant(monday, weeks[0], meeting.day, minutesOfClock(periodTimes[first - 1][0]));
  const end = instant(monday, weeks[0], meeting.day, minutesOfClock(periodTimes[last - 1][1]));
  const dates = weeks
    .slice(1)
    .map((week) => instant(monday, week, meeting.day, minutesOfClock(periodTimes[first - 1][0])))
    .map(stamp);
  const description = [
    entry.teacherName && "教师：" + entry.teacherName,
    entry.classNo && "教学班：" + entry.classNo,
    "周次：" + weekLabel(weeks),
    entry.creditText && "学分：" + entry.creditText,
  ]
    .filter(Boolean)
    .join("\n");
  const uid = [student, entry.doJxbId || entry.kchId || entry.name, meeting.day, first, last]
    .join("-")
    .replace(/[\r\n]/g, "");
  return [
    "BEGIN:VEVENT",
    "UID:" + escapeText(uid) + "@timetable.zhengfang",
    "DTSTAMP:" + stamp(now),
    "DTSTART:" + stamp(start),
    "DTEND:" + stamp(end),
    ...(dates.length ? ["RDATE:" + dates.join(",")] : []),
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
