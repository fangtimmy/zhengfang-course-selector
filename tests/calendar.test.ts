import { expect, test } from "bun:test";
import { buildCalendar, weekOneMonday, type CalendarEntry } from "../server/calendar";

const start = weekOneMonday("2027-02-22");
const now = Date.UTC(2027, 0, 1, 0, 0, 0);
const events = (ics: string) => ics.split("BEGIN:VEVENT").slice(1).map((part) => part.split("END:VEVENT")[0]);
const unfold = (ics: string) => ics.replace(/\r\n /g, "");
const entry = (slots: CalendarEntry["slots"], patch: Partial<CalendarEntry> = {}): CalendarEntry => ({
  name: "高等数学",
  doJxbId: "D",
  classNo: "01",
  teacherName: "张老师",
  location: "理学楼 301",
  creditText: "4.0",
  slots,
  ...patch,
});
const build = (entries: CalendarEntry[]) => buildCalendar(entries, { start, student: "20260001", now });

test("groups contiguous periods into one event per day", () => {
  const calendar = build([
    entry([
      [1, 1, 1],
      [1, 1, 2],
      [1, 3, 3],
      [1, 3, 4],
    ]),
  ]);
  const blocks = events(calendar);
  expect(blocks).toHaveLength(2);
  expect(blocks[0]).toContain("DTSTART:20270222T000000Z");
  expect(blocks[0]).toContain("DTEND:20270222T013500Z");
  expect(calendar).not.toContain("RRULE:");
  expect(calendar).not.toContain("EXDATE:");
  expect(blocks[1]).toContain("DTSTART:20270224T015000Z");
  expect(blocks[1]).toContain("DTEND:20270224T032500Z");
});

test("periods that meet in different weeks never share an event", () => {
  const slots = [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((week) => [week, 1, 1] as const),
    ...[9, 10, 11, 12, 13, 14, 15, 16].map((week) => [week, 1, 2] as const),
  ];
  const blocks = events(build([entry(slots)]));
  expect(blocks).toHaveLength(2);
  const [first, second] = blocks;
  for (const block of blocks) expect(block).toContain("RRULE:FREQ=WEEKLY;COUNT=8");
  expect(unfold(first)).toContain("周次：1-8周");
  expect(first).toContain("DTSTART:20270222T000000Z");
  expect(first).toContain("DTEND:20270222T004500Z");
  expect(unfold(second)).toContain("周次：9-16周");
  expect(second).toContain("DTSTART:20270419T005000Z");
  expect(second).toContain("DTEND:20270419T013500Z");
});

test("alternating weeks use a single biweekly series", () => {
  const calendar = build([
    entry([
      [1, 2, 1],
      [3, 2, 1],
      [5, 2, 1],
      [1, 2, 2],
      [3, 2, 2],
      [5, 2, 2],
    ]),
  ]);
  const blocks = events(calendar);
  expect(blocks).toHaveLength(1);
  const [block] = blocks;
  expect(block).toContain("DTSTART:20270223T000000Z");
  expect(block).toContain("DTEND:20270223T013500Z");
  expect(block).toContain("RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=3");
  expect(block).not.toContain("EXDATE:");
  expect(unfold(block)).toContain("DESCRIPTION:教师：张老师\\n教学班：01\\n周次：1\\,3\\,5周\\n学分：4.0");
});

test("skipped even weeks are excluded without shortening the series", () => {
  const [block] = events(build([entry([[8, 1, 10], [2, 1, 10], [4, 1, 10], [4, 1, 10]])]));
  expect(block).toContain("DTSTART:20270301T103000Z");
  expect(block).toContain("RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=4");
  expect(block.match(/^EXDATE:.*$/gm)).toEqual(["EXDATE:20270329T103000Z"]);
});

test("Shanghai wall clock times convert to UTC", () => {
  const [block] = events(build([entry([[1, 1, 10]])]));
  expect(block).toContain("DTSTART:20270222T103000Z");
  expect(block).toContain("DTEND:20270222T111500Z");
});

test("text is escaped and long lines fold on UTF-8 boundaries", () => {
  const long = "非常长的课程名称,".repeat(8) + ";换行\n第二行";
  const [block] = events(build([entry([[1, 1, 1]], { name: long, location: "教学楼;B,101" })]));
  expect(unfold(block)).toContain("SUMMARY:非常长的课程名称\\,非常长的课程名称");
  expect(unfold(block)).toContain("\\;换行\\n第二行");
  expect(block).toContain("LOCATION:教学楼\\;B\\,101");
  for (const line of block.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
});

test("events keep a stable UID and stay byte-identical for the same input", () => {
  const input = [entry([[1, 1, 1], [1, 1, 2], [2, 1, 1], [2, 1, 2]])];
  const calendar = build(input);
  expect(calendar).toBe(build(input));
  expect(events(calendar)).toHaveLength(1);
  expect(calendar).toMatch(/UID:20260001-1-1-2-[0-9a-f]{16}@timetable\.zhengfang\r\n/);
  expect(calendar).toContain("RRULE:FREQ=WEEKLY;COUNT=2");
  expect(calendar).not.toContain("RDATE:");
  expect(buildCalendar(input, { start, student: "20260001", now: now + 1000 })).not.toBe(calendar);
});

test("UIDs stay within 255 octets for long doJxbId values and unsafe characters", () => {
  const longId = "202531400222-" + "a1b2c3d4".repeat(32) + '["080900X140B005"\\,"课程"]';
  const calendar = build([
    entry([[1, 1, 1], [1, 1, 2]], { doJxbId: longId }),
    entry([[1, 1, 1], [1, 1, 2]], { doJxbId: longId + "-2", name: "另一门课" }),
  ]);
  const uids = calendar.match(/^UID:(.*)$/gm)!.map((line) => line.slice(4));
  expect(uids).toHaveLength(2);
  expect(new Set(uids).size).toBe(2);
  for (const uid of uids) {
    expect(new TextEncoder().encode(uid).length).toBeLessThanOrEqual(255);
    expect(uid).toMatch(/^[A-Za-z0-9._@-]+$/);
  }
});

test("different meetings of one course get different UIDs", () => {
  const [first, second] = events(build([entry([[1, 1, 1], [1, 1, 2], [1, 2, 1], [1, 2, 2]])]));
  const uid = (block: string) => block.match(/^UID:(.*)$/m)![1];
  expect(uid(first)).not.toBe(uid(second));
});

test("an empty timetable yields a valid empty calendar", () => {
  const calendar = build([]);
  expect(calendar.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  expect(calendar.endsWith("END:VCALENDAR\r\n")).toBe(true);
  expect(calendar).not.toContain("BEGIN:VEVENT");
  expect(calendar).toContain("X-WR-TIMEZONE:Asia/Shanghai");
});

test("start must be a real Monday", () => {
  expect(() => weekOneMonday("2027-02-23")).toThrow("周一");
  expect(() => weekOneMonday("2027-02-30")).toThrow("有效日期");
  expect(() => weekOneMonday(undefined)).toThrow("YYYY-MM-DD");
});
