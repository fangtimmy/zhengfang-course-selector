import { expect, test } from "bun:test";
import { fixture } from "./school";

test("published timetables remain independent of enrollment and respect class and term visibility", async () => {
  using f = fixture();
  f.options.closed = true;
  await f.login();
  const personal = "/timetables/query?year=2026&term=3";
  const group = personal + "&classId=B";
  const own = await f.run(personal);
  expect(own.entries[0].slots).toEqual(
    [3, 4].flatMap((period) => [1, 3, 5, 8, 10, 12].map((week) => [week, 2, period])),
  );
  expect(own.entries[1]).toMatchObject({ name: "课程实践", slots: [] });
  expect((await f.run("/timetables/options?scope=class")).classes).toEqual([
    { label: "计算机一班", value: "B" },
  ]);
  const result = await f.run(group);
  expect(result.className).toBe("计算机一班");
  expect(result.entries.map((entry: { name: string }) => entry.name)).toEqual(["数据结构", "课程实践/1周"]);
  const count = f.requests.length;
  await f.run(group);
  await f.run(personal);
  expect(f.requests).toHaveLength(count);
  expect((await f.api(personal + "&classId=invalid")).status).toBe(400);
  for (const path of [personal, group])
    expect(await (await f.api(path.replace("term=3", "term=12"))).json()).toMatchObject({
      code: "timetable_closed",
    });
  expect(f.requests.filter((name) => name === "bjkbdy_cxBjKb")).toHaveLength(1);
  expect(f.requests.some((name) => name.includes("Zzxk"))).toBe(false);
  expect((await f.run("/bootstrap")).timetable).toBeNull();
  await f.login();
  await f.run(personal);
  expect(f.requests.filter((name) => name === "xskbcx_cxXsgrkb")).toHaveLength(3);
});
