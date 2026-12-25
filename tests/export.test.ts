import { expect, test } from "bun:test";
import { fixture } from "./school";

test("calendar export requires a session and a week-one Monday, and returns an empty calendar", async () => {
  using f = fixture();
  const url = "/timetables/export?source=selected&format=ics";
  expect((await f.api(url + "&start=2027-02-22")).status).toBe(401);
  await f.login();
  expect((await f.api(url)).status).toBe(400);
  expect((await f.api(url + "&start=2027-02-23")).status).toBe(400);
  const response = await f.api(url + "&start=2027-02-22");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
  expect(response.headers.get("content-disposition")).toContain('filename="timetable.ics"');
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.text();
  expect(body.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  expect(body).not.toContain("BEGIN:VEVENT");
});

test("the removed webcal subscription endpoint is gone", async () => {
  using f = fixture();
  await f.login();
  for (const url of ["/timetable.ics", "/timetable.ics?start=2027-02-22"]) {
    expect((await f.api(url)).status).toBe(404);
  }
});

test("sources without class times cannot be exported as a calendar", async () => {
  using f = fixture();
  await f.login();
  for (const source of ["academic", "textbooks"]) {
    const query = "source=" + source + "&year=2026&term=3";
    const ics = await f.api("/timetables/export?format=ics&start=2027-02-22&" + query);
    expect(ics.status).toBe(400);
    expect((await ics.json()).code).toBe("calendar_unsupported");
    expect((await f.api("/timetables/export?format=csv&" + query)).status).toBe(200);
  }
});

test("exports use the requested class, semester and source, including read-only selection", async () => {
  using f = fixture();
  await f.login();
  const endpoint = "/timetables/export?year=2026&term=3&";
  const ics = endpoint + "format=ics&start=2027-02-22&source=";
  expect((await f.api(ics + "class")).status).toBe(400);
  const group = await (await f.api(ics + "class&classId=B")).text();
  expect(group).toContain("SUMMARY:数据结构");
  expect(group).toContain("LOCATION:理学楼 301");
  expect(group).toContain("DTSTART:20270223T015000Z");
  expect(group).toContain("RRULE:FREQ=WEEKLY;COUNT=12");
  expect(group.match(/^EXDATE:.*$/gm)).toEqual([
    "EXDATE:20270302T015000Z",
    "EXDATE:20270316T015000Z",
    "EXDATE:20270330T015000Z",
    "EXDATE:20270406T015000Z",
    "EXDATE:20270420T015000Z",
    "EXDATE:20270504T015000Z",
  ]);
  expect(group).not.toContain("课程实践");
  const personal = await (await f.api(endpoint + "format=csv&source=personal")).text();
  expect(personal).toContain("高等数学");
  expect(personal).toContain("课程实践");
  expect(f.requests.some((request) => request.startsWith("zzxkyzb"))).toBe(false);
  f.options.closed = true;
  f.options.timetable = [{ kcmc: "实验课", sksj: "星期一第1-2节{1-16周}" }];
  for (const url of [ics + "selected"]) {
    const calendar = await (await f.api(url)).text();
    expect(calendar.match(/^SUMMARY:实验课$/gm)).toHaveLength(1);
    expect(calendar).toContain("RRULE:FREQ=WEEKLY;COUNT=16");
    expect(calendar).not.toContain("EXDATE:");
  }
});

test("course list exports preserve academic filters and textbook details", async () => {
  using f = fixture();
  await f.login();
  const csv = "/timetables/export?format=csv&source=";
  const response = await f.api(csv + "academic&status=passed");
  expect(response.headers.get("content-type")).toContain("text/csv");
  expect(await response.text()).toContain("高等数学");
  expect(await (await f.api(csv + "academic&status=studying")).text()).not.toContain("高等数学");
  f.options.textbooks = [{ kcmc: '=测试,"课程"', jcxx: "教材名称/张老师/大学出版社/第八版", zdzt: "已订" }];
  const books = await (await f.api(csv + "textbooks&year=2026&term=3")).text();
  expect(books).toContain(`"'=测试,""课程"""`);
  expect(books).toContain("第八版");
  expect(books).toContain("已订");
});
