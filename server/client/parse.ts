import { load } from "cheerio";
import type { Fields, Row } from "./http";
import { labels } from "./metadata";
import { ApiError } from "../jobs";

export function inputs(html: string): Fields {
  const $ = load(html);
  const values: Fields = {};
  $("input").each((_, el) => {
    const { id, name, value } = el.attribs;
    if (id) values[id] = value || "";
    if (name && !values[name]) values[name] = value || "";
  });
  return values;
}
export function parseCategories(html: string) {
  const fields = inputs(html);
  for (const [id, key] of Object.entries({
    firstKklxmc: "first_kklxmc",
    firstKklxdm: "first_kklxdm",
    firstXkkzId: "first_xkkz_id",
    firstNjdmId: "first_njdm_id",
    firstZyhId: "first_zyh_id",
    firstXkkzXh: "first_xkkz_xh",
  })) {
    if (fields[id]) fields[key] = fields[id];
  }
  fields.jg_id = fields.jg_id_1 || fields.jg_id || "";
  fields.xkly ||= "1";
  const hasRound = !!fields.xklc;
  fields.xklc ||= "2";
  const $ = load(html);
  const tabs = $("[role=tab][data-toggle=tab]").toArray();
  const items = $('[onclick*="queryCourse("]')
    .toArray()
    .map((el, id) => {
      const args =
        el.attribs.onclick
          .match(/queryCourse\((.*?)\)/)?.[1]
          .split(",")
          .slice(1)
          .map((v) => v.trim().replace(/^['"]|['"]$/g, "")) || [];
      const [kklxdm, xkkzId, grade, zyhId, order = ""] = args;
      return {
        id,
        name: $(tabs[id] || el)
          .text()
          .trim(),
        kklxdm,
        xkkzId,
        grade,
        zyhId,
        order,
      };
    });
  if (!items.length && fields.first_kklxdm) {
    fields.xkly = "0";
    items.push({
      id: 0,
      name: fields.first_kklxmc,
      kklxdm: fields.first_kklxdm,
      xkkzId: fields.first_xkkz_id || "",
      grade: fields.first_njdm_id || fields.njdm_id || "",
      zyhId: fields.first_zyh_id || "",
      order: fields.first_xkkz_xh || "",
    });
  }
  if (!items.length) {
    const notice = $("body").text().replace(/\s+/g, "");
    if (/不属于选课阶段|不在(?:当前)?选课时间|选课(?:尚未开始|已结束|未开放)/.test(notice))
      throw new ApiError("当前不在选课时间内", "enrollment_closed", 409);
    if (notice.includes("不在可选课名单中"))
      throw new ApiError("当前账号不在可选课名单中", "enrollment_ineligible", 403);
    throw new ApiError("无法识别教务选课首页", "parse_error", 502);
  }
  return { fields, items, hasRound };
}
export type Category = ReturnType<typeof parseCategories>["items"][number];
export type Slot = [week: number, day: number, period: number];
export function ranges(spec: string, max: number) {
  const values = new Set<number>();
  for (const range of spec.split(/[,，]/)) {
    const [first, last = first] = range.trim().split("-").map(Number);
    if (first >= 1 && last <= max) for (let i = first; i <= last; i++) values.add(i);
  }
  return [...values];
}
export function parseSlots(text: string) {
  const slots: Slot[] = [];
  for (const [, weekday, periods, weeks] of text.matchAll(
    /(?:星期|周)([一二三四五六日天])第([\d,，-]+)节\{([^}]+)\}/g,
  )) {
    const day = " 一二三四五六日".indexOf(weekday.replace("天", "日"));
    for (const week of ranges(weeks.replace(/周|[（(][单双][）)]/g, ""), 53)) {
      if (weeks.includes(week % 2 ? "双" : "单")) continue;
      for (const period of ranges(periods, 24)) slots.push([week, day, period]);
    }
  }
  return slots;
}
export function credit(row: Row) {
  const raw = row.xf === "" ? row.jxbxf : (row.xf ?? row.jxbxf);
  const creditValue = raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
  return { creditValue, creditText: creditValue?.toFixed(1) ?? "" };
}
export function teachingClass(row: Row, detail: Row = {}, index = 1) {
  const get = (...names: string[]) => {
    for (const name of names) {
      const value = row[name] === "" ? detail[name] : (row[name] ?? detail[name]);
      if (value != null && value !== "") return String(value).trim();
    }
    return "";
  };
  const sksj = get("sksj").replace(/<br\s*\/?>/gi, ", ");
  const teachers = get("jsxx")
    .split(";")
    .filter(Boolean)
    .map((t) =>
      t
        .trim()
        .split("/")
        .map((value) => value.trim()),
    );
  const classNo = get("jxbmc").match(/-(\d{5})\s*$/)?.[1] || get("jxbh", "right_jxb_id", "jxb_id");
  return {
    index,
    classNo,
    courseName: get("kcmc", "jxbmc"),
    kchId: get("t_kch_id", "kch_id"),
    jxbId: get("jxb_id"),
    doJxbId: get("do_jxb_id", "right_do_jxb_id"),
    teacherName: teachers.map((t) => t[1] || t[0]).join("、"),
    teacherTitle: teachers
      .map((t) => t[2])
      .filter(Boolean)
      .join("、"),
    teacherJghId: teachers.map((t) => t[0]).join(";"),
    location: get("jxdd").replace(/<br\s*\/?>/gi, ", "),
    sksj,
    slots: parseSlots(sksj),
    ...credit({ xf: get("xf", "jxbxf") }),
    selectedCount: get("yxzrs") || "?",
    capacity: get("jxbrl", "jxbrs") || "?",
    courseProperty: get("kcxzmc", "kclbmc", "kcxz") || "未标注性质",
    academy: get("kkxymc"),
    remark: get("xkbz"),
  };
}
export type TeachingClass = ReturnType<typeof teachingClass>;
export function matchingCategories(row: Row, categories: Category[]) {
  let matches: Category[] = [];
  for (const [key, value] of [
    ["xkkzId", row.xkkz_id],
    ["kklxdm", row.kklxdm],
    ["name", row.kklxmc],
  ] as const) {
    const hint = String(value ?? "").trim();
    if (!hint) continue;
    const narrowed = (matches.length ? matches : categories).filter((c) => c[key] === hint);
    if (narrowed.length === 1) return narrowed;
    if (narrowed.length) matches = narrowed;
  }
  return matches;
}
export function timetable(rows: Row[], fields: Fields, categories: Category[]) {
  const entries = rows.map((row) => {
    const cls = teachingClass(row);
    const matches = matchingCategories(row, categories);
    return {
      ...cls,
      name: cls.courseName,
      categoryId: matches.length === 1 ? matches[0].id : null,
      cxbj: String(row.cxbj ?? "0"),
      kklxmc: String(row.kklxmc ?? ""),
      zixf: String(row.zixf ?? "0"),
      sxbj: String(row.sxbj ?? "0"),
      sfktk: String(row.sfktk ?? "1"),
      rawData: row,
    };
  });
  const ids = (key: "kchId" | "jxbId" | "doJxbId") => [
    ...new Set(entries.map((entry) => entry[key]).filter(Boolean)),
  ];
  return {
    entries,
    selectedCourseIds: ids("kchId"),
    selectedClassIds: ids("jxbId"),
    selectedDoJxbIds: ids("doJxbId"),
    maxCredit: Number(fields.xkzgxf) || 32,
    currentCredit: entries.reduce((sum, entry) => sum + (entry.creditValue || 0), 0),
    updatedAt: Date.now(),
    stale: false,
  };
}
export type Timetable = ReturnType<typeof timetable>;
export function details(html: string, kind: string) {
  const $ = load(html);
  const result: Fields = {};
  $("td,th,label,.control-label").each((_, el) => {
    const label = $(el)
      .text()
      .trim()
      .replace(/[：:]$/, "")
      .trim();
    const key = labels[kind][label];
    if (key) result[key] = ($(el).next().text() || $(el).parent().next().text()).trim();
  });
  if (!Object.keys(result).length) throw new ApiError("详情解析为空", "parse_error", 502);
  if (kind !== "academic") return result;
  const hoursBreakdown = $("tr")
    .toArray()
    .flatMap((row) => {
      const fields = $(row)
        .find("td.align-center")
        .toArray()
        .map((td) => $(td).text().trim());
      const [item, weekly, total, mark] = fields;
      return fields.length === 4 ? [{ item, weekly, total, mark }] : [];
    });
  return { ...result, hoursBreakdown, totalHours: html.match(/课程学时[：:]\s*([\d.]+)/)?.[1] };
}
