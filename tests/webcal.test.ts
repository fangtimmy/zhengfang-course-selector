import { expect, test } from "bun:test";
import { fixture } from "./school";

test("webcal export requires a session and a week-one Monday, and returns an empty calendar", async () => {
  using f = fixture();
  expect((await f.api("/timetable.ics?start=2027-02-22")).status).toBe(401);
  await f.login();
  expect((await f.api("/timetable.ics")).status).toBe(400);
  expect((await f.api("/timetable.ics?start=2027-02-23")).status).toBe(400);
  const response = await f.api("/timetable.ics?start=2027-02-22");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
  expect(response.headers.get("content-disposition")).toContain('filename="timetable.ics"');
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.text();
  expect(body.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  expect(body).not.toContain("BEGIN:VEVENT");
});
