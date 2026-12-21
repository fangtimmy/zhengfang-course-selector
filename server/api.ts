import { responses as responseModels } from "./responses";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { Session } from "./session";
import { ApiError, type Progress, type Priority } from "./jobs";
import { ruleDocument } from "./schedule/rules";
import { Workspace } from "./schedule/workspace";
import { sources, sourceSchema, querySchema, resultSchema } from "./client/course-query";
import { weekOneMonday } from "./calendar";
import { exportSchema, timetableFile } from "./timetable-export";

const id = z.string().trim().min(1);
const categoryId = z.coerce.number().int().nonnegative();
const page = z.coerce.number().int().positive().default(1);
const refresh = z.enum(["0", "1"]).default("0");
const empty = z.object({});
const login = z.object({
  baseUrl: z.url({ protocol: /^https?$/ }),
  disableSslVerify: z.boolean().optional(),
});
const section = z.object({ categoryId, kchId: id, doJxbId: id });
const edits = z.object({
  required: z.boolean().optional(),
  credits: z.number().nonnegative().optional(),
  pinnedClassNos: z.array(id).optional(),
});
const candidate = edits.extend({ categoryId, kchId: id, classNo: id.optional() });
const jobSchema = z.object({
  id,
  status: z.enum(["queued", "running", "cancelled", "succeeded", "failed"]),
  name: id,
  message: z.string(),
  cancellable: z.boolean(),
  queuedAt: z.number(),
  startedAt: z.number().optional(),
  endedAt: z.number().optional(),
  completed: z.number().optional(),
  total: z.number().optional(),
  position: z.number().optional(),
  errorCode: id.optional(),
  result: z.unknown().optional(),
});
const json = (schema: object) => ({ "application/json": { schema } });
const taskResponse = {
  description: "异步任务，读取 /jobs/{id} 获取进度和完成后的 result",
  content: json(z.toJSONSchema(jobSchema)),
};
const errorResponse = {
  description: "请求失败",
  content: json(z.toJSONSchema(z.object({ error: z.string(), code: z.string() }))),
};

export function createApi(session = new Session()) {
  const api = new Hono();
  const { queue, events } = session;
  const models: Record<string, z.ZodType> = {
    "post /timetables/query": resultSchema,
    ...responseModels,
    "/jobs": z.object({ items: z.array(jobSchema) }),
    "/jobs/{id}": jobSchema,
  };
  const paths: Record<string, Record<string, unknown>> = {};
  api.onError((error, c) => {
    const problem = error instanceof ApiError ? error : new ApiError(error.message, "upstream_error", 502);
    return c.json({ error: problem.message, code: problem.code }, problem.status as 400);
  });
  function endpoint<S extends z.ZodType>(
    method: "get" | "post" | "delete",
    path: string,
    name: string,
    schema: S,
    run: (data: z.output<S>, p: Progress) => unknown,
    priority: Priority | "local" = "normal",
  ) {
    const doc = z.toJSONSchema(schema, { io: "input" });
    const body = method === "post";
    const parameters = body
      ? []
      : Object.entries(doc.properties || {}).map(([key, value]) => ({
          name: key,
          in: path.includes("{" + key + "}") ? "path" : "query",
          schema: value,
          required: doc.required?.includes(key),
        }));
    const queued = priority !== "local";
    const model = models[method + " " + path] ?? models[path];
    const responses = {
      200: { description: "执行结果", content: json(z.toJSONSchema(model)) },
      ...(queued ? { 202: taskResponse } : {}),
      default: errorResponse,
    };
    const operation = {
      summary: name,
      operationId: method + "_" + path.slice(1).replace(/[^a-zA-Z0-9]+/g, "_"),
      tags: [path.split("/")[1]],
      parameters: [
        ...parameters,
        {
          in: "header",
          name: "X-Session-Id",
          required: false,
          description: "与 /bootstrap 的 sessionId 一致，防止切换账号后使用旧页面提交",
          schema: { type: "string" },
        },
        ...(queued
          ? [{ in: "header", name: "Prefer", schema: { type: "string", enum: ["respond-async"] } }]
          : []),
      ],
      responses,
      ...(body ? { requestBody: { required: !!doc.required?.length || !!doc.oneOf || !!doc.anyOf, content: json(doc) } } : {}),
    };
    paths[path] = { ...paths[path], [method]: operation };
    const handler = async (c: Context) => {
      const expectedSession = c.req.header("X-Session-Id") ?? session.id;
      let raw: unknown = { ...c.req.query(), ...c.req.param() };
      if (body) {
        const text = await c.req.text();
        try {
          raw = text.trim() ? JSON.parse(text) : {};
        } catch {
          throw new ApiError("请提交有效的 JSON");
        }
      }
      if (expectedSession !== session.id)
        throw new ApiError("当前账号已切换，请重新获取会话", "session_changed", 409);
      const parsed = schema.safeParse(raw);
      if (!parsed.success)
        throw new ApiError(parsed.error.issues.map((e) => e.path.join(".") + " " + e.message).join("，"));
      const data = parsed.data;
      const requestData = data as Record<string, unknown>;
      const snapshot =
        (path === "/schedule/state" && session.snapshot) ||
        (requestData.refresh === "0" &&
          ((path === "/timetable" && session.snapshot) ||
            (path === "/categories" && session.account.courses.categories.length)));
      if (priority === "local" || snapshot)
        return c.json(
          (await run(data, {
            signal: c.req.raw.signal,
            report: () => {},
            checkpoint: async () => {},
          })) as object,
        );
      const asyncMode = c.req.header("Prefer") === "respond-async";
      const key = method + path + Bun.hash(JSON.stringify(data));
      const work = queue.enqueue(
        key,
        name,
        async (p) => {
          try {
            const result = await run(data, p);
            if (method !== "get") events.log(name + "完成");
            return result;
          } catch (error) {
            if (error instanceof ApiError && error.code === "session_expired" && !path.startsWith("/login"))
              session.reset(true);
            if (!p.signal.aborted) events.log(name + "失败 · " + String(error), { level: "error" });
            throw error;
          }
        },
        priority,
        asyncMode,
      );
      if (asyncMode) {
        c.header("Location", "/api/v1/jobs/" + work.task.id);
        return c.json(work.task, 202);
      }
      return c.json((await work.done) as object);
    };
    api.on(method.toUpperCase(), path.replace(/\{(\w+)\}/g, ":$1"), handler);
  }
  const get = <S extends z.ZodObject>(
    path: string,
    name: string,
    schema: S,
    run: (data: z.output<S>, p: Progress) => unknown,
    priority: Priority | "local" = "normal",
  ) => endpoint("get", path, name, schema, run, priority);
  const post = <S extends z.ZodType>(
    path: string,
    name: string,
    schema: S,
    run: (data: z.output<S>, p: Progress) => unknown,
    priority: Priority | "local" = "normal",
  ) => endpoint("post", path, name, schema, run, priority);
  get("/health", "服务状态", empty, () => ({ ok: true }), "local");
  get("/bootstrap", "本地会话、课程大类与课表快照", empty, () => session.bootstrap(), "local");
  get("/settings", "当前设置", empty, () => session.settings(), "local");
  post(
    "/settings",
    "更新 SSL 设置",
    z.object({ disableSslVerify: z.boolean() }),
    (d) => session.settings(d.disableSslVerify),
    "local",
  );
  post(
    "/login",
    "账号登录",
    login.extend({
      studentNumber: z.string().optional(),
      password: z.string().optional(),
      useSaved: z.boolean().optional(),
      accountId: id.optional(),
      saveCredentials: z.boolean().optional(),
    }),
    (d, p) => session.login(p, d),
  );
  post("/login/cookie", "Cookie 登录", login.extend({ cookies: id }), (d, p) => session.login(p, d));
  get("/accounts", "读取已登录与已保存的账号", empty, () => session.accounts(), "local");
  post("/accounts/switch", "切换到已登录账号", z.object({ accountId: id }), (d) =>
    session.switchAccount(d.accountId),
  );
  post("/accounts/forget", "删除保存的密码，保留已有登录", z.object({ accountId: id }), (d) =>
    session.forget(d.accountId),
  );
  post("/logout", "退出当前会话", empty, () => {
    session.reset();
    return { ok: true };
  });
  post(
    "/addresses/test",
    "测试教务地址",
    z.object({
      addresses: z.array(z.object({ url: id, label: z.string().optional() })),
      disableSslVerify: z.boolean().optional(),
    }),
    (d, p) => session.probe(p, d.addresses, d.disableSslVerify),
  );
  get("/jobs", "任务队列", empty, () => ({ items: queue.snapshot() }), "local");
  get("/jobs/{id}", "任务详情与结果", z.object({ id }), (d) => queue.get(d.id), "local");
  endpoint(
    "delete",
    "/jobs/{id}",
    "取消排队或读取中的任务",
    z.object({ id }),
    (d) => queue.cancel(d.id),
    "local",
  );
  get("/logs", "本地日志", empty, () => ({ items: events.logs }), "local");
  post(
    "/logs/clear",
    "清空日志",
    empty,
    () => {
      events.logs = [];
      return { ok: true };
    },
    "local",
  );
  api.get("/events", (c) =>
    events.stream(c.req.raw.signal, () => [
      [
        "snapshot",
        { jobs: queue.snapshot(), logs: events.logs, sessionId: session.id, timetable: session.snapshot },
      ],
    ]),
  );
  paths["/events"] = {
    get: {
      summary: "实时进度，连接时发送 snapshot，增量事件 job、log、session、accounts、invalidate 和 timetable",
      responses: {
        200: { description: "SSE", content: { "text/event-stream": { schema: { type: "string" } } } },
      },
    },
  };
  get("/tree/state", "课程树快照", empty, () => session.account.courses.tree(), "local");
  get("/categories", "按需加载选课大类，refresh=1 重新获取", z.object({ refresh }), async (d, p) => {
    const account = session.account;
    const result = await account.courses.index(p, d.refresh === "1");
    if (d.refresh === "0") return result;
    account.schedule.invalidate();
    account.schedule = new Workspace(account.courses);
    events.emit("invalidate", { schedule: true });
    return result;
  });
  post(
    "/courses/search",
    "查询课程分页",
    z.object({
      categoryId,
      page,
      filters: z.record(z.string(), z.union([z.string(), z.array(z.string())])).default({}),
      refresh: z.boolean().default(false),
    }),
    async (d, p) => {
      const { courses, schedule } = session.account;
      await courses.index(p);
      p.report(`${courses.categories[d.categoryId]?.name} · 第 ${d.page} 页`);
      const data = await courses.page(p.signal, d.categoryId, d.page, d.filters, d.refresh);
      if (d.refresh) {
        schedule.invalidate();
        events.emit("invalidate", { schedule: true });
      }
      return data;
    },
  );
  get("/classes", "加载教学班", z.object({ category_id: categoryId, kch_id: id, refresh }), async (d, p) => {
    const { courses, schedule } = session.account;
    p.report(courses.info(d.category_id, d.kch_id).courseName);
    const result = await courses.classes(p.signal, d.category_id, d.kch_id, d.refresh === "1");
    if (d.refresh === "1") {
      schedule.invalidate();
      events.emit("invalidate", { schedule: true });
    }
    return result;
  });
  get(
    "/course-filter-options",
    "加载筛选选项",
    z.object({ type: id, page, q: z.string().optional(), college_id: z.string().optional() }),
    (d, p) => session.account.courses.options(p.signal, d.type, d.page, d.q, d.college_id),
  );
  for (const kind of ["course", "teacher", "academic"] as const) {
    const label = { course: "课程", teacher: "教师", academic: "学业课程" }[kind];
    get(
      "/" + (kind === "academic" ? "academic-course" : kind) + "-detail",
      label + "详情",
      z.object({ kch_id: id, jgh_id: kind === "teacher" ? id : id.optional() }),
      (d, p) => session.account.courses.detail(p.signal, kind, d.kch_id, d.jgh_id),
    );
  }
  post(
    "/courses/export",
    "导出全部课程",
    empty,
    async (_, p) => {
      const { courses } = session.account;
      await courses.index(p);
      return courses.export(p);
    },
    "bulk",
  );
  get("/timetables/sources", "课表数据源", empty, () => sources, "local");
  get(
    "/timetables/options",
    "按来源读取课表选项",
    z.object({ source: sourceSchema.optional(), scope: z.enum(["personal", "class"]).optional(), refresh }),
    (d, p) => {
      const source = d.source ?? d.scope;
      if (!source) throw new ApiError("请选择课表来源");
      return session.account.courseQuery.options(p, source, d.refresh === "1");
    },
  );
  async function queryTimetable(input: z.output<typeof querySchema>, p: Progress) {
    const account = session.account;
    const previous = account.courses.snapshot;
    const result = await account.courseQuery.query(p, input);
    p.signal.throwIfAborted();
    if (result.capabilities.enrollment && account.courses.snapshot !== previous) changed();
    return result;
  }
  post(
    "/timetables/query",
    "查询课表。选课时课表省略学期读取当前选课，指定学期只读查询",
    querySchema,
    queryTimetable,
    "bulk",
  );
  get(
    "/timetables/query",
    "教务个人课表，指定 classId 查询班级课表",
    z.object({
      year: id.describe("选项中的学年值"),
      term: id.describe("选项中的学期代码"),
      classId: id.optional(),
      refresh,
    }),
    (d, p) => session.account.timetables.query(p, d.year, d.term, d.classId, d.refresh === "1"),
  );
  const changed = () => {
    const { courses, schedule } = session.account;
    schedule.invalidate();
    events.emit("timetable", courses.table);
  };
  get("/timetable", "读取选课系统的已选课表，refresh=1 主动刷新", z.object({ refresh }), async (d, p) => {
    const { courses } = session.account;
    const table = await courses.loadTable(p, d.refresh === "1");
    if (d.refresh === "1") changed();
    return table;
  });
  async function exportTimetable(c: Context, legacy = false) {
    const sessionId = c.req.header("X-Session-Id") ?? session.id;
    if (sessionId !== session.id)
      throw new ApiError("当前账号已切换，请重新获取会话", "session_changed", 409);
    const raw = c.req.query();
    const parsed = exportSchema.safeParse(legacy ? { source: "selected", ...raw, format: "ics" } : raw);
    if (!parsed.success) throw new ApiError("请选择有效的课表来源和导出格式");
    const params = parsed.data;
    const input = querySchema.safeParse({ ...params, refresh: params.refresh === "1" });
    if (!input.success) throw new ApiError("请提供该课表来源所需的学年、学期和班级");
    const start = params.format === "ics" ? weekOneMonday(params.start) : null;
    const { student } = session.account;
    const key = "export:" + sessionId + ":" + JSON.stringify(input.data);
    const work = queue.enqueue(key, "导出课表", (p) => queryTimetable(input.data, p), "bulk");
    const result = await work.done as Awaited<ReturnType<typeof queryTimetable>>;
    if (sessionId !== session.id) throw new ApiError("账号已切换，请重新导出", "session_changed", 409);
    return timetableFile(result, params, student, start);
  }
  api.get("/timetables/export", (c) => exportTimetable(c));
  api.get("/timetable.ics", (c) => exportTimetable(c, true));
  const exportDoc = z.toJSONSchema(exportSchema, { io: "input" });
  paths["/timetables/export"] = {
    get: {
      summary: "按课表查询条件导出 CSV 或 iCalendar，日历需提供第 1 周周一",
      parameters: Object.entries(exportDoc.properties || {}).map(([name, schema]) => ({
        name, in: "query", schema, required: exportDoc.required?.includes(name),
      })),
      responses: {
        200: {
          description: "课表文件",
          content: { "text/csv": { schema: { type: "string" } }, "text/calendar": { schema: { type: "string" } } },
        },
        default: errorResponse,
      },
    },
  };
  paths["/timetable.ics"] = {
    get: {
      summary: "导出已选课表为 iCalendar，start 为第 1 周周一（YYYY-MM-DD），可通过 webcal:// 订阅",
      parameters: [
        {
          name: "start",
          in: "query",
          required: true,
          description: "第 1 周周一，例如 2027-02-22",
          schema: { type: "string", format: "date" },
        },
      ],
      responses: {
        200: { description: "iCalendar 文件", content: { "text/calendar": { schema: { type: "string" } } } },
        default: errorResponse,
      },
    },
  };
  for (const action of ["choose", "withdraw"] as const) {
    post(
      "/" + action,
      action === "choose" ? "选择一个教学班" : "退选一个教学班",
      action === "choose" ? section : section.omit({ categoryId: true }),
      async (d, p) => {
        const { courses } = session.account;
        const before = await courses.loadTable(p);
        try {
          return await courses.change(p, action, d);
        } finally {
          if (courses.table !== before) changed();
        }
      },
      "enrollment",
    );
  }
  get(
    "/academic-status",
    "学业情况",
    z.object({ refresh, tree_only: refresh.default("1") }),
    (d, p) => session.account.academic.status(p, d.refresh === "1", d.tree_only === "0"),
    "bulk",
  );
  get("/academic-gpa-detail", "绩点详情", empty, (_, p) => session.account.academic.gpa(p.signal));
  get("/academic-node-courses", "学业节点课程", z.object({ node_id: id, refresh }), (d, p) =>
    session.account.academic.node(p.signal, d.node_id, d.refresh === "1"),
  );
  get("/schedule/state", "排课候选、规则目录与当前参数", empty, async (_, p) => {
    const { courses, schedule } = session.account;
    await courses.loadTable(p);
    return schedule.state();
  });
  post(
    "/schedule/candidates",
    "添加排课候选",
    z.object({
      items: z.array(candidate).optional(),
      selection: z.object({ includes: z.array(candidate) }).optional(),
      fromTimetable: z.boolean().optional(),
      statuses: z.array(id).optional(),
    }),
    async (d, p) => {
      const { courses, schedule } = session.account;
      await courses.loadTable(p);
      return schedule.add(p, d);
    },
    "bulk",
  );
  post("/schedule/candidates/update", "调整候选课程", edits.extend({ key: id }), (d) =>
    session.account.schedule.modify("update", d),
  );
  post("/schedule/candidates/remove", "移除候选课程", z.object({ key: id }), (d) =>
    session.account.schedule.modify("remove", d),
  );
  post("/schedule/candidates/clear", "清空候选课程", empty, () =>
    session.account.schedule.modify("clear", {}),
  );
  post(
    "/schedule/load",
    "加载排课教学班",
    z.object({ refresh: z.boolean().optional() }),
    (d, p) => session.account.schedule.load(p, d.refresh),
    "bulk",
  );
  post(
    "/schedule/rules",
    "保存规则并按软偏好重排",
    z.object({ rules: ruleDocument, planId: id.nullish() }),
    (d, p) => session.account.schedule.save(p, d.rules, d.planId || undefined),
  );
  post(
    "/schedule/solve",
    "生成排课方案",
    z.object({
      rules: ruleDocument.optional(),
      maxSolutions: z.number().int().min(1).max(20000).optional(),
      timeBudgetMs: z.number().int().min(50).max(10000).optional(),
    }),
    (d, p) => session.account.schedule.solve(p, d),
  );
  get("/schedule/plans", "读取排课方案分页", z.object({ planId: id, offset: categoryId }), (d, p) =>
    session.account.schedule.page(p, d.planId, d.offset),
  );
  const spec = {
    openapi: "3.1.0",
    info: {
      title: "正方教务 API",
      version: "2.0.0",
      description:
        "登录只验证教务身份。学业查询与选课独立。/categories 和 /timetable 首次访问时加载选课数据，enrollment_closed 表示当前不在选课阶段。多个账号可同时登录，通过 /accounts/switch 切换，建议携带 X-Session-Id。选课使用教学班的 doJxbId，退课使用已选课表返回的 doJxbId。读取按会话缓存，refresh=1 可更新。发送 Prefer: respond-async 获取任务 ID，通过 /events 和 /jobs/{id} 读取进度和结果。提交结果未知时请先刷新已选课表。",
    },
    servers: [{ url: "/api/v1" }],
    paths,
  };
  return { api, spec, session };
}
