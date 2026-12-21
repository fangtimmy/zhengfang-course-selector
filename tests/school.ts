import { rmSync, writeFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/index";
import { createApi } from "../server/api";
import { Session } from "../server/session";

export function fixture(legacy?: { student_number: string; password: string }) {
  const requests: string[] = [];
  const searches: URLSearchParams[] = [];
  const options = {
    delay: 0,
    submit: "ok",
    empty: false,
    tableFailure: false,
    expired: false,
    closed: false,
    timetable: [] as Record<string, string>[],
    textbooks: [] as Record<string, string>[],
  };
  const course = { kch_id: "M", kcmc: "高等数学", xf: "2.0", jxb_id: "A", yxzrs: "2" };
  const section = {
    ...course,
    jxbh: "01",
    do_jxb_id: "D",
    jxbrl: "30",
    sksj: "星期一第1-2节{1-16周}",
    jxdd: "教学楼 101",
    kklxmc: "主修课程",
  };
  const selected = new Set<string>();
  const school = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const action = new URL(request.url).pathname.split("/").at(-1)!.replace(".html", "");
      requests.push(action);
      if (options.delay) await Bun.sleep(options.delay);
      switch (action) {
        case "login_getPublicKey": {
          const key = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ format: "jwk" });
          return Response.json({ modulus: key.n, exponent: key.e });
        }
        case "login_slogin": {
          const name = new URLSearchParams(await request.text()).get("yhm");
          return new Response(null, {
            status: 302,
            headers: { "Set-Cookie": "sid=mock-" + name + "; Path=/" },
          });
        }
      }
      const cookie = request.headers.get("cookie");
      if (options.expired || !cookie?.includes("sid=mock")) return new Response("login", { status: 401 });
      switch (action) {
        case "index_cxYhxxIndex":
          return new Response('<div class="media-heading">测试</div>');
        case "xskbcx_cxXskbcxIndex":
        case "bjkbdy_cxBjkbdyIndex":
          return new Response(
            '<select id="xnm"><option value="2026" selected>2026-2027</option></select>' +
              '<select id="xqm"><option value="3">1</option><option value="12">2</option></select>' +
              '<select id="bh_id"><option value="">全部</option><option value="B">计算机一班</option></select>',
          );
        case "bjkbdy_cxBjkbdyTjkbList": {
          const form = new URLSearchParams(await request.text());
          return Response.json({
            items: [{ bh_id: form.get("bh_id"), xnm: form.get("xnm"), xqm: form.get("xqm"), tjkbzdm: "id" }],
          });
        }
        case "bjkbdy_cxXnxqsfkz":
          return Response.json(
            new URLSearchParams(await request.text()).get("xqm") === "12" ? "true" : "false",
          );
        case "xskbcx_cxXsgrkb":
        case "bjkbdy_cxBjKb": {
          const form = new URLSearchParams(await request.text());
          const group = action.startsWith("bjkbdy");
          if (group && form.get("tjkbzdm") !== "id") return new Response("invalid", { status: 400 });
          return Response.json({
            xkkg: form.get("xqm") !== "12",
            kbList: [
              {
                kcmc: group ? "数据结构" : "高等数学",
                xqj: "2",
                jcs: "3-4",
                zcd: "1-5周(单),8-12周（双）",
                xm: "张老师",
                cdmc: "理学楼 301",
              },
            ],
            sjkList: [group ? { sjkcgs: "课程实践/1周" } : { kcmc: "课程实践", qsjsz: "1周" }],
            jxhjkcList: [],
          });
        }
        case "xsxyqk_cxXsxyqkIndex":
          return new Response(
            '<input id="xh_id" value="mock"><ul><li id="liX" sfmjd="1" jdkcsx="1"><p class="title1" id="pX" sftg="1" yxxf="2" yqzdxf="2">必修课程</p><span id="showKcX"></span></li></ul>',
          );
        case "xsxyqk_cxJxzxjhxfyqKcxx":
          return Response.json([{ KCH_ID: "M", KCMC: "高等数学", XF: 2, XDZT: "4" }]);
        case "zzxkyzb_cxZzxkYzbIndex":
          if (options.closed)
            return new Response("<p>对不起，当前不属于选课阶段，如有需要，请与管理员联系！</p>");
          return new Response(
            '<input id="firstKklxmc" value="主修课程"><input id="firstKklxdm" value="1"><input id="firstXkkzId" value="x"><input id="njdm_id" value="2026">',
          );
        case "zzxkyzb_cxZzxkYzbChoosedDisplay":
          return options.tableFailure
            ? new Response("busy", { status: 503 })
            : Response.json(selected.has(cookie) ? [section] : options.timetable);
        case "tjxkyzb_cxXkResultTjxkYzb": {
          if (new URL(request.url).searchParams.has("layout"))
            return new Response(
              '<select id="xkxnm"><option value="2026" selected>2026-2027</option></select>' +
                '<select id="xkxqm"><option value="3" selected>1</option><option value="12">2</option></select>',
            );
          return Response.json({ items: options.textbooks, totalResult: options.textbooks.length });
        }
        case "zzxkyzb_cxZzxkYzbPartDisplay":
          searches.push(new URLSearchParams(await request.text()));
          return Response.json({ tmpList: [course] });
        case "zzxkyzbjk_cxJxbWithKchZzxkYzb":
          return Response.json(
            options.empty
              ? []
              : [
                  section,
                  { ...section, jxb_id: "B", do_jxb_id: "E", jxbh: "02", sksj: "星期三第3-4节{1-16周}" },
                ],
          );
        case "zzxkyzbjk_xkBcZyZzxkYzb":
        case "zzxkyzb_tuikBcZzxkYzb": {
          const form = new URLSearchParams(await request.text());
          if (!form.get("jxb_ids") || form.get("kch_id") !== "M")
            return new Response("invalid", { status: 400 });
          if (options.submit === "reject") return Response.json({ flag: "0", msg: "余量不足" });
          if (options.submit === "unknown") return new Response("busy", { status: 503 });
          if (action.includes("xkBc")) selected.add(cookie);
          else selected.delete(cookie);
          return Response.json({ flag: "1" });
        }
        default:
          return new Response("unhandled", { status: 404 });
      }
    },
  });
  const credentialsFile = join(tmpdir(), "jwxt-test-" + crypto.randomUUID());
  if (legacy)
    writeFileSync(credentialsFile, JSON.stringify({ ...legacy, baseUrl: school.url.origin }), {
      mode: 0o600,
    });
  const session = new Session(credentialsFile);
  const app = createApp(createApi(session));
  const baseUrl = school.url.origin;
  const api = (path: string, body?: object, asyncMode = false) =>
    app.request("/api/v1" + path, {
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json", Prefer: asyncMode ? "respond-async" : "" },
    });
  async function run(path: string, body?: object, asyncMode = false) {
    const response = await api(path, body, asyncMode);
    const result = await response.json();
    if (!response.ok) throw new Error(path + ": " + JSON.stringify(result));
    return result;
  }
  const login = () => run("/login/cookie", { baseUrl, cookies: "sid=mock" });
  return {
    requests,
    searches,
    options,
    session,
    credentialsFile,
    app,
    api,
    run,
    login,
    baseUrl,
    [Symbol.dispose]() {
      session.reset();
      school.stop(true);
      rmSync(credentialsFile, { force: true });
    },
  };
}
