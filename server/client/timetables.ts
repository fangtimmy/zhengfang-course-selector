import { load } from "cheerio";
import { ApiError, type Progress } from "../jobs";
import type { Fields, Row, Transport } from "./http";
import { ranges, type Slot } from "./parse";

export type Scope = "personal" | "class";
const pages = {
  personal: "/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151&layout=default",
  class: "/kbdy/bjkbdy_cxBjkbdyIndex.html?gnmkdm=N214505&layout=default",
};

function parseOptions(html: string, scope: Scope) {
  const $ = load(html);
  function choices(id: string) {
    return $("#" + id + " option")
      .toArray()
      .flatMap((el) => {
        const value = $(el).attr("value")?.trim();
        const label = $(el).text().trim();
        return value && label ? [{ value, label }] : [];
      });
  }
  const years = choices("xnm");
  const terms = choices("xqm");
  const classes = scope === "class" ? choices("bh_id") : [];
  if (!years.length || !terms.length || (scope === "class" && !classes.length))
    throw new ApiError("无法读取教务课表查询选项", "parse_error", 502);
  return {
    years,
    terms,
    classes,
    year: String($("#xnm").val() || years[0].value),
    term: String($("#xqm").val() || terms[0].value),
  };
}
export type TimetableOptions = ReturnType<typeof parseOptions>;

function read(row: Row, ...keys: string[]) {
  for (const key of keys) {
    const value = String(row[key] ?? "").trim();
    if (value) return value.replace(/<br\s*\/?\s*>/gi, "、");
  }
  return "";
}
function meeting(row: Row) {
  const day = Number(row.xqj);
  const periods = read(row, "jcs", "jc").replace(/[第节\s]/g, "");
  const weeks = read(row, "zcd", "qsjsz", "zc");
  const slots: Slot[] = [];
  const active = new Set<number>();
  for (const part of weeks.replace(/\s/g, "").split(/[,，、]/)) {
    const spec = part.replace(/周|[（(]?[单双][）)]?/g, "").replace(/[~～—]/g, "-");
    for (const week of ranges(spec, 53)) {
      if (!part.includes(week % 2 ? "双" : "单")) active.add(week);
    }
  }
  if (Number.isInteger(day) && day >= 1 && day <= 7) {
    for (const period of ranges(periods, 24)) for (const week of active) slots.push([week, day, period]);
  }
  const extra = read(row, "sjkcgs", "qtkcgs", "jxhjkcgs");
  const name = read(row, "kcmc", "jxhjmc") || extra;
  if (!name) throw new ApiError("无法识别课表中的课程", "parse_error", 502);
  return {
    name,
    courseCode: read(row, "kch"),
    section: read(row, "jxbmc"),
    location: read(row, "cdmc"),
    teacher: read(row, "xm", "jsxm"),
    credits: read(row, "xf"),
    weeks,
    periods,
    day: slots.length ? day : null,
    slots,
    notes: read(row, "xkbz", "bz"),
  };
}
interface Payload {
  kbList?: Row[];
  sjkList?: Row[];
  jxhjkcList?: Row[];
  xsxx?: Row;
  xnxqsfkz?: string | boolean;
  xkkg?: boolean;
  jfckbkg?: boolean;
}
function assertPublished(flag: unknown) {
  if (String(flag) === "true") throw new ApiError("该学期课表尚未开放查询", "timetable_closed", 403);
}
export function parseTimetable(data: Payload) {
  if (!data || typeof data !== "object") throw new ApiError("无法读取教务课表", "parse_error", 502);
  assertPublished(data.xnxqsfkz === "true" || data.xnxqsfkz === true || data.xkkg === false);
  if (data.jfckbkg === false)
    throw new ApiError("教务系统限制了本学期的课表查询", "timetable_restricted", 403);
  const { kbList, sjkList = [], jxhjkcList = [] } = data;
  if (!Array.isArray(kbList) || !Array.isArray(sjkList) || !Array.isArray(jxhjkcList))
    throw new ApiError("教务课表格式异常", "parse_error", 502);
  return {
    updatedAt: Date.now(),
    className: read(data.xsxx || {}, "BJMC"),
    entries: [...kbList, ...sjkList, ...jxhjkcList].map(meeting),
  };
}
export type PublishedTimetable = ReturnType<typeof parseTimetable>;

export class Timetables {
  private optionsByScope = new Map<Scope, TimetableOptions>();
  private results = new Map<string, PublishedTimetable>();
  constructor(private http: Transport) {}
  async options(p: Progress, scope: Scope, refresh = false) {
    const cached = this.optionsByScope.get(scope);
    if (cached && !refresh) return cached;
    p.report(scope === "class" ? "正在加载学期和班级" : "正在加载学期");
    const options = parseOptions(await this.http.request(pages[scope], p.signal), scope);
    this.optionsByScope.set(scope, options);
    return options;
  }
  async query(p: Progress, year: string, term: string, classId?: string, refresh = false) {
    const key = JSON.stringify([year, term, classId]);
    const cached = this.results.get(key);
    if (cached && !refresh) return cached;
    const args = { xnm: year, xqm: term, kzlx: "ck" };
    let data: Payload;
    let className: string | undefined;
    if (classId) {
      const options = await this.options(p, "class");
      const group = options.classes.find((item) => item.value === classId);
      if (!group) throw new ApiError("请选择教务系统提供的班级");
      className = group.label;
      p.report("正在匹配班级", 0, 3);
      const list = await this.http.json<{ items: Row[] }>(
        "/kbdy/bjkbdy_cxBjkbdyTjkbList.html?gnmkdm=N214505",
        p.signal,
        { xnm: year, xqm: term, bh_id: classId, "queryModel.showCount": "15", "queryModel.currentPage": "1" },
      );
      if (!Array.isArray(list?.items)) throw new ApiError("无法读取班级列表", "parse_error", 502);
      const row = list.items.find(
        (row) => String(row.bh_id) === classId && String(row.xnm) === year && String(row.xqm) === term,
      );
      if (!row) throw new ApiError("该学期没有此班级的课表", "timetable_not_found", 404);
      const form: Fields = { ...args, bh_id: classId, zxszjjs: "false" };
      for (const field of ["xnmc", "xqmmc", "xqh_id", "njdm_id", "zyh_id", "tjkbzdm", "tjkbzxsdm"])
        form[field] = read(row, field);
      p.report("正在确认班级课表开放状态", 1, 3);
      const restricted = await this.http.json<unknown>(
        "/kbdy/bjkbdy_cxXnxqsfkz.html?gnmkdm=N214505",
        p.signal,
        form,
      );
      assertPublished(restricted);
      if (String(restricted) !== "false") throw new ApiError("无法确认课表开放状态", "parse_error", 502);
      p.report("正在加载班级课表", 2, 3);
      data = await this.http.json<Payload>("/kbdy/bjkbdy_cxBjKb.html?gnmkdm=N214505", p.signal, form);
    } else {
      p.report("正在加载个人课表");
      data = await this.http.json<Payload>("/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151", p.signal, {
        ...args,
        xsdm: "",
        kclbdm: "",
        kclxdm: "",
      });
    }
    const result = parseTimetable(data);
    if (className) result.className = className;
    this.results.set(key, result);
    return result;
  }
}
