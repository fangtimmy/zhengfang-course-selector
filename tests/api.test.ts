import { parseCategories, parseSlots } from "../server/client/parse";
import { expect, test } from "bun:test";
import { JobQueue } from "../server/jobs";
import { fixture } from "./school";

const classes = "/classes?category_id=0&kch_id=M";
const item = { categoryId: 0, kchId: "M" };
const choose = { ...item, doJxbId: "D" };

test("login only verifies identity, snapshots and cached reads stay local", async () => {
  using f = fixture();
  const { app, baseUrl, run, requests } = f;
  await run("/login", { baseUrl, studentNumber: "demo", password: "dummy" });
  expect(requests).toEqual(["login_getPublicKey", "login_slogin", "index_cxYhxxIndex"]);
  const stream = await f.api("/events");
  const reader = stream.body!.getReader();
  expect(new TextDecoder().decode((await reader.read()).value)).toContain("event: snapshot");
  await reader.cancel();
  expect((await run("/bootstrap")).timetable).toBeNull();
  expect(requests).toHaveLength(3);
  await run("/timetable");
  await Promise.all(
    ["/bootstrap", "/timetable", "/schedule/state", "/categories", "/jobs", "/logs"].map((path) => run(path)),
  );
  expect(requests).toHaveLength(5);
  const spec = await (await app.request("/openapi.json")).json();
  expect(spec.paths["/choose"].post.responses["202"]).toBeTruthy();
  expect((await app.request("/docs")).status).toBe(200);
  expect(JSON.stringify(await run("/jobs"))).not.toContain("dummy");
});

test("academic access survives a closed selection period and enrollment can reopen in place", async () => {
  using f = fixture();
  f.options.closed = true;
  const login = await f.login();
  expect(f.requests).toEqual(["index_cxYhxxIndex"]);
  await f.run("/academic-status");
  expect(f.requests).toEqual(["index_cxYhxxIndex", "xsxyqk_cxXsxyqkIndex"]);
  expect(await (await f.api("/timetable")).json()).toMatchObject({ code: "enrollment_closed" });
  expect(f.requests.at(-1)).toBe("zzxkyzb_cxZzxkYzbIndex");
  expect((await f.run("/academic-node-courses?node_id=X"))[0].name).toBe("高等数学");
  f.options.closed = false;
  f.options.tableFailure = true;
  expect((await f.api("/timetable")).status).toBe(502);
  expect((await f.run("/bootstrap")).sessionId).toBe(login.sessionId);
  f.options.tableFailure = false;
  expect((await f.run("/timetable")).entries).toEqual([]);
  expect(f.requests.filter((path) => path.endsWith("YzbIndex"))).toHaveLength(2);
});

test("concurrent reads, solver worker, reranking and export share session data", async () => {
  using f = fixture();
  const { run, requests } = f;
  await f.login();
  f.options.delay = 15;
  const [a, b] = await Promise.all([run("/courses/search", item, true), run("/courses/search", item, true)]);
  expect(a.id).toBe(b.id);
  await run("/courses/search", item);
  expect((await run("/jobs/" + a.id)).result.courses[0].kchId).toBe("M");
  const [data] = await Promise.all([run(classes), run(classes), run(classes)]);
  expect(data.classes[0].slots).toHaveLength(32);
  await run("/schedule/candidates", { items: [item] });
  await run("/schedule/load", {});
  const plan = await run("/schedule/solve", {});
  expect(plan.totalFamilies).toBe(2);
  const page = await run("/schedule/plans?planId=" + plan.planId + "&offset=1");
  expect(page.plans.length).toBe(1);
  const rules = plan.rules;
  rules.rules.push({ id: "extra", type: "free_days", enabled: true, params: { days: [1] } });
  const updated = await run("/schedule/rules", { planId: plan.planId, rules });
  expect(updated.ranking.totalFamilies).toBe(2);
  expect((await run("/courses/export", {})).classCount).toBe(2);
  expect(requests).toHaveLength(5);
  await run(classes + "&refresh=1");
  expect(requests).toHaveLength(6);
  expect((await f.api("/schedule/plans?planId=" + updated.ranking.planId + "&offset=0")).status).toBe(409);
});

test("explicit refresh and cancellation also work for empty results", async () => {
  using f = fixture();
  await f.login();
  f.options.empty = true;
  await f.run("/courses/search", item);
  await f.run(classes);
  await f.run(classes);
  expect(f.requests).toHaveLength(4);
  const { state } = await f.run("/schedule/candidates", { items: [item] });
  expect(state.candidates[0]).toMatchObject({ classesLoaded: true, classCount: 0 });
  const plan = await f.run("/schedule/solve", {});
  expect(plan.analysis.blockedCourses[0].detail).toBe("无可用教学班");
  expect(f.requests).toHaveLength(5);
  f.options.delay = 150;
  const job = await f.run(classes + "&refresh=1", undefined, true);
  expect(job.cancellable).toBe(true);
  const path = "/jobs/" + job.id;
  expect((await f.run("/timetable")).entries).toEqual([]);
  await f.app.request("/api/v1" + path, { method: "DELETE" });
  // Aborting the upstream fetch completes asynchronously after the DELETE response.
  const deadline = performance.now() + 1000;
  let task = await f.run(path);
  while (task.status === "running" && performance.now() < deadline) {
    await Bun.sleep(10);
    task = await f.run(path);
  }
  expect(task.status).toBe("cancelled");
});

test("import uses the selected timetable directly and fetches sections only on demand", async () => {
  using f = fixture();
  await f.login();
  const selected = { kch_id: "M", kcmc: "高等数学", xf: "2.0", xkkz_id: "x", do_jxb_id: "D" };
  f.options.timetable = [selected, { ...selected, xkkz_id: "" }];
  await f.run("/timetable");
  const before = f.requests.length;
  const body = { fromTimetable: true };
  const result = await f.run("/schedule/candidates", body);
  expect(result).toMatchObject({ added: 1, unresolved: [] });
  expect(result.state.candidates[0]).toMatchObject({
    ...item,
    courseName: "高等数学",
    credits: 2,
    classesLoaded: false,
  });
  expect((await f.run("/schedule/candidates", body)).updated).toBe(1);
  expect(f.requests).toHaveLength(before);
  expect((await f.run("/schedule/load", {})).loaded).toBe(1);
  expect((await f.run(classes)).classCount).toBe(2);
  expect((await f.run("/schedule/solve", {})).totalFamilies).toBe(2);
  expect(f.requests.slice(before)).toEqual(["zzxkyzbjk_cxJxbWithKchZzxkYzb"]);
});

test("unknown categories use a scoped search and reject same-name courses with a different ID", async () => {
  using f = fixture();
  await f.login();
  f.options.timetable = [
    { kch_id: "other", kcmc: "高等数学" },
    { kch_id: "M", kcmc: "高等数学" },
  ];
  const body = { fromTimetable: true };
  const result = await f.run("/schedule/candidates", body);
  expect(result.added).toBe(1);
  expect(result.unresolved).toEqual([{ kchId: "other", courseName: "高等数学", categoryId: null }]);
  expect(result.state.candidates[0]).toMatchObject(item);
  await f.run("/schedule/candidates", body);
  expect(f.searches).toHaveLength(1);
  expect(f.searches[0].get("filter_list[0]")).toBe("高等数学");
  expect(f.searches[0].get("kspage")).toBe("1");
});

test("one submit and one sync, cached import, no refresh on rejection or retry on uncertainty", async () => {
  using f = fixture();
  const { run, requests, api, options } = f;
  await f.login();
  await run("/courses/search", item);
  await run(classes);
  options.delay = 10;
  const [first, second] = await Promise.all([run("/choose", choose), run("/choose", choose)]);
  expect(first.timetable.entries).toHaveLength(1);
  expect(second.timetable).toEqual(first.timetable);
  await run("/schedule/candidates", { fromTimetable: true });
  expect(requests).toHaveLength(7);
  await run("/withdraw", choose);
  expect(requests).toHaveLength(9);
  options.submit = "reject";
  expect((await api("/choose", choose)).status).toBe(409);
  expect(requests).toHaveLength(10);
  options.submit = "unknown";
  expect((await (await api("/choose", choose)).json()).code).toBe("outcome_unknown");
  expect((await run("/timetable")).stale).toBe(true);
  expect((await api("/choose", choose)).status).toBe(409);
  expect(requests).toHaveLength(11);
  await run("/timetable?refresh=1");
  options.submit = "ok";
  options.tableFailure = true;
  expect((await run("/choose", choose)).timetable.stale).toBe(true);
  expect(requests).toHaveLength(14);
});

test("bulk work yields to a non-cancellable submission between requests", async () => {
  const queue = new JobQueue(() => {});
  const gate = Promise.withResolvers<void>();
  const seen: string[] = [];
  const bulk = queue.enqueue(
    "bulk",
    "批量读取",
    async (p) => {
      seen.push("read");
      await gate.promise;
      await p.checkpoint();
      seen.push("resume");
    },
    "bulk",
  );
  const normal = queue.enqueue("other", "读取", async () => {
    seen.push("other");
  });
  const submit = queue.enqueue(
    "submit",
    "提交",
    async () => {
      expect(() => queue.cancel(submit.task.id)).toThrow();
      seen.push("submit");
    },
    "enrollment",
  );
  expect(normal.task.position).toBe(2);
  gate.resolve();
  await Promise.all([bulk.done, submit.done, normal.done]);
  expect(seen).toEqual(["read", "submit", "resume", "other"]);
});

test("category tabs, single-category fallback and alternating weeks", () => {
  const tabs = parseCategories(
    "<a data-toggle='tab' role='tab' onclick=\"queryCourse(this,'2','a','2026','m','3')\">任选课程</a>",
  );
  expect(tabs.items[0]).toMatchObject({
    id: 0,
    name: "任选课程",
    kklxdm: "2",
    xkkzId: "a",
    zyhId: "m",
    order: "3",
  });
  expect(
    parseCategories('<input id="first_kklxdm" value="2"><input id="first_kklxmc" value="任选课程">').items[0]
      .name,
  ).toBe("任选课程");
  expect(parseSlots("星期三第1-2节{1-4周(双)}")).toEqual([
    [2, 3, 1],
    [2, 3, 2],
    [4, 3, 1],
    [4, 3, 2],
  ]);
});

test("academic tree loads nodes on demand and reuses them until account change", async () => {
  using f = fixture();
  await f.login();
  expect((await f.run("/academic-status")).nodes[0].name).toBe("必修课程");
  expect(f.requests).toHaveLength(2);
  const courses = await f.run("/academic-node-courses?node_id=X");
  expect(courses[0]).toMatchObject({ kchId: "M", name: "高等数学", statusType: "passed" });
  await f.run("/academic-status?tree_only=0");
  expect(f.requests).toHaveLength(3);
  const previous = f.session.id;
  await f.login();
  expect(f.session.id).not.toBe(previous);
  expect((await f.api("/academic-node-courses?node_id=X")).status).toBe(400);
});

test("all timetable sources share one course model and retain mixed and read-only results", async () => {
  using f = fixture();
  await f.login();
  const path = "/timetables/query";
  const semester = { year: "2026", term: "3" };
  expect(await f.run("/timetables/sources")).toHaveLength(5);
  const spec = await (await f.app.request("/openapi.json")).json();
  expect(spec.paths[path].post.requestBody.required).toBe(true);
  expect(spec.paths[path].get).toBeDefined();
  expect((await f.api(path, { source: "class", ...semester })).status).toBe(400);
  expect((await f.api(path, { source: "selected", year: "2026" })).status).toBe(400);
  const personal = await f.run(path, { source: "personal", ...semester });
  expect(personal.capabilities.grid).toBe(true);
  expect(personal.courses[0].meetings).toMatchObject([{ weekday: 2, periods: [3,4], weeks: [1,3,5,8,10,12] }]);
  expect(personal.courses[1]).toMatchObject({ name: "课程实践", meetings: [] });
  const group = await f.run(path, { source: "class", ...semester, classId: "B" });
  expect(group.summary.className).toBe("计算机一班");
  expect(group.courses[0].status.domain).toBe("class");
  const academic = await f.run(path, { source: "academic" });
  expect(academic.courses[0]).toMatchObject({ name: "高等数学", status: { code: "passed" }, meetings: [] });
  expect(academic.capabilities.grid).toBe(false);
  expect(f.requests.some((action) => action.startsWith("zzxkyzb"))).toBe(false);
  f.options.closed = true;
  f.options.timetable = [{ kch_id: "M", kcmc: "高等数学", xf: "2", do_jxb_id: "D", sxbj: "0",
    sksj: "星期一第1-2节{1-16周}, 星期一第5-6节{9-16周}" }];
  const readonly = await f.run(path, { source: "selected" });
  expect(readonly.summary).toMatchObject({ count: 1, credits: 2 });
  expect(readonly.courses[0].meetings).toHaveLength(2);
  expect(readonly.courses[0]).toMatchObject({ status: { label: "待筛选" }, actions: [] });
  expect((await f.run("/bootstrap")).timetable).toBeNull();
  expect(f.requests.some((action) => action.startsWith("tjxkyzb"))).toBe(false);
  expect(await f.run("/timetables/options?source=textbooks")).toMatchObject(semester);
  f.options.textbooks = [{ kcmc: "高等数学", jcxx: "高等数学/同济大学/高等教育出版社/第八版", zdzt: "已订", jsxx: "1/张老师/讲师" }];
  const books = await f.run(path, { source: "textbooks", ...semester });
  expect(books.courses[0]).toMatchObject({ teachers: ["张老师"], meetings: [], details: { 作者: "同济大学", 版次: "第八版" }, status: { label: "已订" } });
  expect(books.summary.credits).toBeNull();
  f.options.closed = false;
  const active = await f.run(path, { source: "selected", refresh: true });
  expect(active.courses[0].actions).toEqual([{ type: "withdraw", kchId: "M", doJxbId: "D" }]);
  f.options.timetable[0].sfktk = "0";
  const restricted = await f.run(path, { source: "selected", refresh: true });
  expect(restricted.courses[0].actions).toEqual([]);
  expect((await f.api("/withdraw", { kchId: "M", doJxbId: "D" })).status).toBe(403);
  expect(f.requests.some((name) => name.includes("tuik"))).toBe(false);
});

test("schedule honors hard time restrictions without making an enrollment request", async () => {
  using f = fixture();
  await f.login();
  await f.run("/courses/search", item);
  await f.run("/schedule/candidates", { items: [item] });
  await f.run("/schedule/load", {});
  const { rules } = await f.run("/schedule/state");
  rules.rules.push({
    id: "block",
    type: "avoid_slots",
    enabled: true,
    params: {
      weeks: "all",
      cells: [
        [1, 1],
        [3, 3],
      ],
    },
  });
  const plan = await f.run("/schedule/solve", { rules });
  expect(plan.totalFamilies).toBe(0);
  expect(plan.analysis.blockedCourses).toHaveLength(1);
  expect(f.requests).toHaveLength(5);
});
