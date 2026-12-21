import { ApiError, type Progress } from "../jobs";
import { Transport, type Row, type Fields } from "./http";
import {
  credit,
  details,
  inputs,
  matchingCategories,
  parseCategories,
  teachingClass,
  timetable,
  type Category,
  type TeachingClass,
  type Timetable,
} from "./parse";
import { optionSources } from "./metadata";

const names: Fields = {
  collegeIds: "jg_id",
  majorIds: "zyh_id",
  teachingCollegeIds: "kkbm_id",
  gradeIds: "njdm_id",
  courseCategoryIds: "kclb_id",
  courseNatureIds: "kcxzdm",
  courseOwnershipIds: "kcgs",
  teachingModeIds: "jxms",
  weekdayIds: "sksj",
  periodIds: "skjc",
  credits: "xf",
  classNames: "jxbmc",
  recommended: "tjbj",
  hasCapacity: "yl",
  timeConflict: "sksjct",
  retake: "cxbj",
};
const options: Record<string, string[]> = {
  college: ["jg_id", "jgmc"],
  major: ["zyh_id", "zymc"],
  teachingCollege: ["jg_id", "jgmc"],
  courseCategory: ["kclbdm", "kclbmc"],
  courseNature: ["dm", "mc"],
  courseOwnership: ["kcgsdm", "kcgsmc"],
  teachingMode: ["dm", "mc"],
  weekday: ["dm", "mc"],
  period: ["dm", "dm"],
};
export type Filters = Record<string, string | string[]>;
function filterFields(filters: Filters) {
  const data: Fields = {};
  for (const key of Object.keys(filters).sort()) {
    if (key !== "keyword" && !Object.hasOwn(names, key)) continue;
    const value = filters[key];
    const values = Array.isArray(value) ? [...new Set(value)].sort() : value.trim().split(/\s+/);
    values.filter(Boolean).forEach((v, i) => (data[`${names[key] || "filter"}_list[${i}]`] = v));
  }
  return data;
}
function path(action: string) {
  return "/xsxk/zzxkyzb" + action + ".html?gnmkdm=N253512";
}
export function courseKey(categoryId: number, kchId: string) {
  return `${categoryId}:${kchId}`;
}
function summary(categoryId: number, kchId: string, rows: Row[]) {
  return {
    categoryId,
    kchId,
    courseNo: kchId,
    courseName: String(rows[0]?.kcmc || kchId),
    ...credit(rows[0] || {}),
    classCount: rows.length,
  };
}
export type Course = ReturnType<typeof summary>;
interface Page {
  categoryId: number;
  page: number;
  count: number;
  nextPage: number;
  hasMore: boolean;
  courses: Course[];
}
export class Courses {
  categories: Category[] = [];
  fields: Fields = {};
  snapshot?: Timetable;
  get table() {
    if (!this.snapshot) throw new ApiError("请先加载已选课表", "timetable_required", 409);
    return this.snapshot;
  }
  private pages = new Map<string, Page>();
  private timetableCourses = new Map<string, Course>();
  private rows = new Map<string, Row[]>();
  private metadata = new Map<string, unknown>();
  readonly sections = new Map<string, { classes: TeachingClass[]; loadedAt: number }>();
  constructor(readonly http: Transport) {}

  async index(p: Progress, refresh = false) {
    if (!refresh && this.categories.length) return { items: this.categories };
    p.report("正在获取课程大类");
    const { signal } = p;
    const parsed = parseCategories(await this.http.request(path("_cxZzxkYzbIndex"), signal));
    const f = parsed.fields;
    if (!parsed.hasRound && f.first_xkkz_id && f.xszxzt != null && f.first_kklxdm) {
      try {
        const display = await this.http.request(path("_cxZzxkYzbDisplay"), signal, {
          xkkz_id: f.first_xkkz_id,
          kklxdm: f.first_kklxdm,
          xszxzt: f.xszxzt,
          njdm_id: f.njdm_id,
          zyh_id: f.zyh_id || "",
          kspage: "0",
          jspage: "0",
        });
        f.xklc = inputs(display).xklc || f.xklc;
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof ApiError && error.code === "session_expired") throw error;
      }
    }
    this.fields = f;
    this.categories = parsed.items;
    this.rows.clear();
    this.timetableCourses.clear();
    if (this.snapshot) {
      const rows = this.snapshot.entries.map((entry) => entry.rawData);
      const { entries } = timetable(rows, f, this.categories);
      this.snapshot = { ...this.snapshot, entries };
    }
    this.sections.clear();
    this.pages.clear();
    this.metadata.clear();
    return { items: this.categories };
  }
  tree() {
    return {
      items: this.categories.map((c) => ({
        ...c,
        courses: [],
        hasMore: true,
        nextPage: 1,
        loadedPages: [],
        coursesLoaded: false,
      })),
    };
  }
  private pick(keys: string) {
    return Object.fromEntries(keys.split(" ").map((k) => [k, this.fields[k] || ""]));
  }
  async loadTable(p: Progress, refresh = false) {
    if (!refresh && this.snapshot) return this.snapshot;
    await this.index(p);
    p.report("正在获取已选课表");
    return this.refreshTable(p.signal);
  }
  private async refreshTable(signal: AbortSignal) {
    const body = this.pick("jg_id njdm_id zyfx_id bh_id xz ccdm xqh_id xkxnm xkxqm xkly");
    const rows = await this.http.json<Row[]>(path("_cxZzxkYzbChoosedDisplay"), signal, body);
    if (!Array.isArray(rows)) throw new ApiError("课表数据格式异常", "parse_error", 502);
    return (this.snapshot = timetable(rows, this.fields, this.categories));
  }
  private target(id: number) {
    const c = this.categories[id];
    if (!c) throw new ApiError("找不到课程大类，请刷新");
    return {
      rwlx: c.name === "主修课程" ? "1" : "2",
      kklxdm: c.kklxdm,
      xkkz_id: c.xkkzId,
      njdm_id: c.grade,
      zyh_id: c.zyhId,
    };
  }
  private base(id: number) {
    return {
      ...this.pick("xklc xkly xqh_id jg_id zyfx_id bh_id xbm xslbdm mzm xz ccdm xsbj xkxnm xkxqm"),
      ...this.target(id),
      bklx_id: "0",
      sfkkjyxdxnxq: "0",
      sfkknj: "1",
      sfkkzy: "1",
      kzybkxy: "0",
      sfznkx: "0",
      zdkxms: "1",
      sfkxq: "0",
      sfkcfx: "0",
      bbhzxjxb: "0",
      kkbkdj: "0",
      rlkz: "0",
    };
  }
  info(id: number, kchId: string) {
    const key = courseKey(id, kchId);
    const rows = this.rows.get(key);
    if (rows) return summary(id, kchId, rows);

    // Retain course metadata across a withdrawal without treating the selected section as the full list.
    const entry = this.snapshot?.entries.find((e) => e.categoryId === id && e.kchId === kchId);
    if (entry && kchId) {
      this.timetableCourses.set(key, {
        categoryId: id,
        kchId,
        courseNo: kchId,
        courseName: entry.name || kchId,
        creditValue: entry.creditValue,
        creditText: entry.creditText,
        classCount: 0,
      });
    }
    const course = this.timetableCourses.get(key);
    if (!course) throw new ApiError("请先加载课程列表");
    return { ...course, classCount: this.sections.get(key)?.classes.length ?? 0 };
  }
  async page(signal: AbortSignal, id: number, page: number, filters: Filters = {}, refresh = false) {
    const params = filterFields(filters);
    const key = JSON.stringify([id, page, params]);
    const cached = this.pages.get(key);
    if (cached && !refresh) return cached;
    const base = this.base(id);
    const body = {
      ...base,
      njdm_id_1: base.njdm_id,
      zyh_id_1: base.zyh_id,
      bjgkczxbbjwcx: "0",
      kkbk: "1",
      sfkgbcx: "1",
      sfrxtgkcxd: "1",
      tykczgxdcs: "0",
      xkkz_xh: this.categories[id].order,
      xkzgbj: "0",
      kspage: String((page - 1) * 50 + 1),
      jspage: String(page * 50),
      jxbzb: "",
      ...params,
    };
    const { tmpList } = await this.http.json<{ tmpList: Row[] }>(path("_cxZzxkYzbPartDisplay"), signal, body);
    if (!Array.isArray(tmpList)) throw new ApiError("课程分页格式异常", "parse_error", 502);
    const courses: Course[] = [];
    for (const [kchId, records] of Map.groupBy(tmpList, (r) => String(r.kch_id))) {
      const ck = courseKey(id, kchId);
      const merged = new Map<string | number, Row>();
      for (const list of [this.rows.get(ck) || [], records])
        list.forEach((r, i) => merged.set(r.jxb_id || r.do_jxb_id || r.jxbh || r.jxbmc || i, r));
      this.rows.set(ck, [...merged.values()]);
      if (refresh) this.sections.delete(ck);
      courses.push(this.info(id, kchId));
    }
    const result = {
      categoryId: id,
      page,
      courses,
      count: tmpList.length,
      hasMore: tmpList.length >= 50,
      nextPage: page + 1,
    };
    this.pages.set(key, result);
    return result;
  }
  async classes(signal: AbortSignal, id: number, kchId: string, refresh = false) {
    const key = courseKey(id, kchId);
    const course = this.info(id, kchId);
    const cached = this.sections.get(key);
    if (cached && !refresh) return { ...course, ...cached, classCount: cached.classes.length };
    const body = {
      ...this.base(id),
      kkbk: "0",
      njdm_id: this.fields.njdm_id,
      xkxskcgskg: "0",
      kch_id: kchId,
      jxbzcxskg: "0",
      cxbj: "0",
      fxbj: "0",
    };
    const list = await this.http.json<Row[]>(path("jk_cxJxbWithKchZzxkYzb"), signal, body);
    if (!Array.isArray(list)) throw new ApiError("教学班数据格式异常", "parse_error", 502);
    const rows = this.rows.get(key) ?? [];
    const byId = new Map(rows.filter((r) => r.jxb_id).map((r) => [r.jxb_id, r]));
    const classes = list
      .map((r, i) => {
        const detail = byId.get(r.jxb_id) || (!byId.size || !r.jxb_id ? rows[i] : undefined);
        return { ...teachingClass(r, detail, i + 1), courseName: course.courseName, kchId };
      })
      .sort((a, b) => +b.capacity - +b.selectedCount - (+a.capacity - +a.selectedCount));
    const result = { classes, loadedAt: Date.now() };
    this.sections.set(key, result);
    return { ...course, ...result, classCount: classes.length };
  }
  async change(
    p: Progress,
    action: "choose" | "withdraw",
    data: { categoryId?: number; kchId: string; doJxbId: string },
  ) {
    const { categoryId, kchId, doJxbId } = data;
    if (this.table.stale) throw new ApiError("请先刷新课表确认上次提交结果", "stale_timetable", 409);
    const choose = action === "choose";
    if (choose && this.table.selectedDoJxbIds.includes(doJxbId))
      throw new ApiError("该教学班已在课表中", "already_selected", 409);
    const common = { ...this.pick("xkxnm xkxqm"), kch_id: kchId, jxb_ids: doJxbId };
    let form: Fields = { ...common, txbsfrl: "0" };
    if (choose) {
      if (
        categoryId == null ||
        !this.sections.get(courseKey(categoryId, kchId))?.classes.some((cls) => cls.doJxbId === doJxbId)
      )
        throw new ApiError("请先加载对应教学班");
      form = {
        ...common,
        ...this.target(categoryId),
        kcmc: this.info(categoryId, kchId).courseName,
        rlkz: "0",
        rlzlkz: "0",
        sxbj: "0",
        xxkbj: "0",
        qz: "0",
        cxbj: "0",
        xklc: "1",
      };
    } else {
      const entry = this.table.entries.find((e) => e.kchId === kchId && e.doJxbId === doJxbId);
      if (!entry) throw new ApiError("当前课表中找不到该教学班");
      if (entry.sfktk !== "1") throw new ApiError("教务系统当前不允许退选该教学班", "withdraw_restricted", 403);
    }
    p.report("已提交，等待教务确认");
    let result: Row;
    try {
      result = await this.http.json<Row>(
        path(choose ? "jk_xkBcZyZzxkYzb" : "_tuikBcZzxkYzb"),
        p.signal,
        form,
      );
      if (!result?.flag && result?.flag !== 0) throw new Error("unknown");
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_expired") throw error;
      this.snapshot = { ...this.table, stale: true };
      throw new ApiError("提交结果未知，请先刷新课表确认", "outcome_unknown", 502);
    }
    const message = String(result.msg || result.message || "");
    if (!["1", "3"].includes(String(result.flag).trim()))
      throw new ApiError(message || "教务未接受本次操作", "enrollment_rejected", 409);
    p.report("提交成功，正在同步课表");
    this.snapshot = { ...this.table, stale: true };
    try {
      await this.refreshTable(p.signal);
    } catch (error) {
      if (error instanceof ApiError && error.code === "session_expired")
        throw new ApiError("提交已成功，教务会话已过期，请重新登录核对课表", "session_expired", 401);
    }
    return { ok: true, message: message || "操作成功", timetable: this.table };
  }
  async detail(signal: AbortSignal, kind: string, id: string, teacher = "") {
    const key = JSON.stringify([kind, id, teacher]);
    if (this.metadata.has(key)) return this.metadata.get(key);
    const academic = kind === "academic";
    const url = academic
      ? `/jxjhgl/common_cxKcJbxx.html?id=${encodeURIComponent(id)}&time=${Date.now()}&gnmkdm=N105515`
      : `/xkgl/common_cx${teacher ? "Js" : "Kc"}xxModel.html?gnmkdm=N253512`;
    const data: Fields = academic ? {} : { kch_id: id };
    if (teacher) data.jgh_id = teacher;
    const detail = details(await this.http.request(url, signal, data), kind);
    const response = academic ? { ...detail, kchId: id } : { detail };
    this.metadata.set(key, response);
    return response;
  }
  async options(signal: AbortSignal, type: string, page: number, q = "", college = "") {
    if (!Object.hasOwn(options, type)) throw new ApiError("无效筛选项");
    const key = JSON.stringify([type, page, q, college]);
    if (this.metadata.has(key)) return this.metadata.get(key);
    const [url, sort, order] = optionSources[type];
    const body: Fields = {
      "queryModel.currentPage": String(page),
      "queryModel.showCount": "20",
      "queryModel.sortName": sort,
      "queryModel.sortOrder": order,
      rangeable: "true",
      minNum: String((page - 1) * 20),
      maxNum: String(page * 20),
    };
    let endpoint = url.slice("/jwglxt".length);
    if (college) body["jg_id_list[0]"] = college;
    if (q) body["filter_list[0]"] = q;
    if (q && type === "college") endpoint = endpoint.replace("jg_id=w", "jg_id=" + encodeURIComponent(q));
    if (q && type === "major") {
      endpoint = "/grid/grid_cxCommonSelectList.html?gnmkdm=N253512";
      Object.assign(body, {
        title: "专业列表",
        "mapper[key]": "zyh_id",
        "mapper[text]": "zymc",
        index: "zyh_id_list",
        checked: "",
        multiselect: "true",
        selectAttr: "true",
        width: "800",
        height: "500",
        gridType: "4",
        "queryModel.sortName": "zymc ",
        text: "专业",
        url: url.split("&gnmkdm")[0],
        parent: "jg_id_list",
        sort: "zyxh",
        order: "asc",
        moreEvent: "dialog",
        multiple: "true",
        hidden: "false",
        showSize: "6",
        more: "true",
        zyh: q,
        _search: "false",
        time: "0",
        jg_id: college,
      });
    }
    const result = await this.http.json<{ items: Row[] } | Row[]>(endpoint, signal, body);
    const [valueKey, labelKey] = options[type];
    const items = (Array.isArray(result) ? result : result.items || []).map((raw) => {
      const value = String(raw[valueKey] ?? "");
      const label = String(raw[labelKey] || value);
      return { value, label, displayLabel: raw.zymc1 || raw.zyjc || label, raw };
    });
    const response = { type, page, hasMore: items.length >= 20, items };
    this.metadata.set(key, response);
    return response;
  }
  async resolveCategory(p: Progress, entry: Timetable["entries"][number]) {
    const { kchId, categoryId } = entry;
    if (!kchId) return;
    if (categoryId != null) return categoryId;
    const matches = matchingCategories(entry.rawData, this.categories);
    const categories = matches.length ? matches : this.categories;
    const cached = categories.find((c) => this.rows.has(courseKey(c.id, kchId)));
    if (cached) return cached.id;

    const keyword = String(entry.rawData.kch ?? "").trim() || entry.name.trim() || kchId;
    for (const category of categories) {
      await p.checkpoint();
      const page = await this.page(p.signal, category.id, 1, { keyword });
      if (page.courses.some((course) => course.kchId === kchId)) return category.id;
    }
  }
  private async *all(p: Progress) {
    for (const cat of this.categories) {
      let page = 1;
      const seen = new Set<string>();
      const pages = new Set<string>();
      while (true) {
        await p.checkpoint();
        p.report(`${cat.name} · 第 ${page} 页`, cat.id, this.categories.length);
        const batch = await this.page(p.signal, cat.id, page++);
        const signature = batch.courses.map((c) => c.kchId + ":" + c.classCount).join("|");
        if (batch.hasMore && pages.has(signature)) throw new ApiError("教务分页重复，请稍后再试");
        pages.add(signature);
        for (const course of batch.courses) {
          if (!seen.has(course.kchId)) yield course;
          seen.add(course.kchId);
        }
        if (!batch.hasMore) break;
      }
    }
  }
  async export(p: Progress) {
    const courses = await Array.fromAsync(this.all(p));
    const categories = this.categories.map((c) => ({
      ...c,
      courses: [] as Awaited<ReturnType<Courses["classes"]>>[],
    }));
    let classCount = 0;
    for (const [i, c] of courses.entries()) {
      await p.checkpoint();
      p.report(`教学班 · ${c.courseName}`, i, courses.length);
      const row = await this.classes(p.signal, c.categoryId, c.kchId);
      categories[c.categoryId].courses.push(row);
      classCount += row.classes.length;
    }
    return {
      exportedAt: new Date().toISOString(),
      baseUrl: this.http.baseUrl,
      categoryCount: categories.length,
      courseCount: courses.length,
      classCount,
      categories,
    };
  }
}
