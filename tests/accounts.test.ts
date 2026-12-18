import { test, expect } from "bun:test";
import { Session } from "../server/session";
import { fixture } from "./school";

test("switching accounts reuses each login, timetable, course cache and schedule and rejects stale writes", async () => {
  using f = fixture();
  const { baseUrl, run } = f;
  const first = await run("/login", {
    baseUrl,
    studentNumber: "A",
    password: "demo-one",
    saveCredentials: true,
  });
  const item = { categoryId: 0, kchId: "M" };
  await run("/courses/search", item);
  await run("/classes?category_id=0&kch_id=M");
  await run("/schedule/candidates", { items: [item] });
  await run("/choose", { ...item, doJxbId: "D" });
  const second = await run("/login", {
    baseUrl,
    studentNumber: "B",
    password: "demo-two",
    saveCredentials: true,
  });
  expect((await run("/bootstrap")).timetable).toBeNull();
  expect((await run("/schedule/state")).candidates).toHaveLength(0);
  const before = f.requests.length;
  const stale = await f.app.request("/api/v1/choose", {
    method: "POST",
    headers: { "X-Session-Id": first.sessionId },
    body: JSON.stringify({ ...item, doJxbId: "D" }),
  });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ code: "session_changed" });
  const switched = await run("/accounts/switch", { accountId: first.accountId });
  expect(switched.accounts).toHaveLength(2);
  expect(switched.sessionId).not.toBe(first.sessionId);
  expect(switched.activeAccountId).toBe(first.accountId);
  await run("/courses/search", item);
  await run("/classes?category_id=0&kch_id=M");
  expect((await run("/timetable")).entries).toHaveLength(1);
  expect((await run("/schedule/state")).candidates).toHaveLength(1);
  expect(f.requests).toHaveLength(before);
  expect((await run("/timetable?refresh=1")).entries).toHaveLength(1);
  await run("/accounts/switch", { accountId: second.accountId });
  expect((await run("/timetable?refresh=1")).entries).toHaveLength(0);
  f.options.expired = true;
  expect((await f.api("/timetable?refresh=1")).status).toBe(401);
  f.options.expired = false;
  expect((await run("/bootstrap")).activeAccountId).toBeNull();
  await run("/accounts/switch", { accountId: first.accountId });
  expect((await run("/bootstrap")).studentNumber).toBe("A");
  await run("/logout", {});
  const restarted = new Session(f.credentialsFile).bootstrap();
  expect(restarted.accounts.map((row) => row.loggedIn)).toEqual([false, false]);
  expect(JSON.stringify(restarted)).not.toContain("demo-");
  expect(restarted.baseUrl).toBe(baseUrl);
});

test("single-account migration, address binding, explicit replacement and independent password removal", async () => {
  using f = fixture({ student_number: "old", password: "old-secret" });
  using other = fixture();
  const { run, baseUrl } = f;
  const initial = await run("/bootstrap");
  expect(initial.baseUrl).toBe(baseUrl);
  const accountId = initial.accounts[0].id;
  expect((await f.api("/login", { baseUrl: other.baseUrl, useSaved: true, accountId })).status).toBe(400);
  expect(other.requests).toHaveLength(0);
  await run("/login", { baseUrl, useSaved: true, accountId });
  const newLogin = await run("/login", {
    baseUrl,
    studentNumber: "old",
    password: "replaced",
    saveCredentials: true,
  });
  expect(newLogin.accountId).toBe(accountId);
  const extra = await run("/login", {
    baseUrl: other.baseUrl,
    studentNumber: "old",
    password: "second",
    saveCredentials: true,
  });
  expect(extra.accountId).not.toBe(accountId);
  expect(new Session(f.credentialsFile).bootstrap().baseUrl).toBe(other.baseUrl);
  await run("/accounts/switch", { accountId });
  expect(new Session(f.credentialsFile).bootstrap().baseUrl).toBe(baseUrl);
  const data = await Bun.file(f.credentialsFile).json();
  expect(data.accounts).toHaveLength(2);
  expect(data.accounts.find((a: { id: string }) => a.id === accountId).password).toBe("replaced");
  await run("/accounts/forget", { accountId });
  expect((await run("/bootstrap")).studentNumber).toBe("old");
  expect(new Session(f.credentialsFile).accounts().accounts.map((a) => a.id)).toEqual([extra.accountId]);
  await run("/logout", {});
  expect((await run("/accounts")).accounts).toHaveLength(1);
  expect((await f.api("/login", { baseUrl, useSaved: true, accountId })).status).toBe(400);
  await run("/accounts/switch", { accountId: extra.accountId });
  expect((await run("/bootstrap")).baseUrl).toBe(other.baseUrl);
});

test("cookie login remembers only the last successful address, failed login preserves active account", async () => {
  using f = fixture();
  using other = fixture();
  const login = await f.login();
  other.options.expired = true;
  const response = await f.api("/login", {
    baseUrl: other.baseUrl,
    studentNumber: "new",
    password: "not-saved",
    saveCredentials: true,
  });
  expect(response.status).toBe(401);
  expect((await f.run("/accounts")).activeAccountId).toBe(login.accountId);
  expect(await Bun.file(f.credentialsFile).json()).toEqual({ lastBaseUrl: f.baseUrl, accounts: [] });
  expect(new Session(f.credentialsFile).bootstrap().baseUrl).toBe(f.baseUrl);
});
