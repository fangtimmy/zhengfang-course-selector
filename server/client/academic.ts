import { load } from "cheerio";
import { ApiError, type Progress } from "../jobs";
import { inputs } from "./parse";
import type { Row, Transport } from "./http";

const status: Record<string, string[]> = {
  1: ["studying", "在修"],
  2: ["failed", "未过"],
  3: ["not_started", "未修"],
  4: ["passed", "已修"],
  21: ["passed", "已修"],
  10: ["warning_ignored", "预警不审核"],
};
function course(r: Row) {
  const v = (key: string) => String(r[key] ?? "");
  const code = v("XDZT");
  const [statusType, label] =
    status[r.MAXCJ === "未开放" ? "1" : code] ||
    (/^[5-9]$/.test(code) ? ["substituted", "课程替代"] : ["unknown", code]);
  return {
    kchId: v("KCH_ID") || v("KCH"),
    kch: v("KCH") || v("KCH_ID"),
    name: v("KCMC"),
    englishName: v("KCYWMC"),
    creditText: v("XF"),
    creditValue: v("XF") ? Number(r.XF) : null,
    statusCode: code,
    statusType,
    status: label,
    score: v("CJ"),
    maxScore: v("MAXCJ"),
    gradePoint: v("JD"),
    academicYear: v("XNMC") || v("JYXDXNMC"),
    term: v("XQMMC") || v("JYXDXQMC"),
    suggestedYear: v("JYXDXNMC"),
    suggestedTerm: v("JYXDXQMC"),
    courseCategory: v("KCLBMC"),
    courseNature: v("KCXZMC"),
    courseFormat: v("KCGSMC"),
    hoursText: v("XSXXXX"),
    planned: v("SFJHKC"),
  };
}
export type AcademicCourse = ReturnType<typeof course>;
interface AcademicNode {
  id: string;
  parentId: string;
  name: string;
  earnedCredit: string;
  requiredCredit: string;
  passed: boolean;
  creditStatus: string;
  creditStatusText: string;
  substituteStatus: string;
  substituteStatusText: string;
  courseSource: string;
  isLeaf: boolean;
  children: AcademicNode[];
  courses: AcademicCourse[];
}
export function parseAcademic(rawHtml: string) {
  const hidden = inputs(rawHtml);
  const params = Object.fromEntries(
    "xh_id cjlrxn cjlrxq bkcjlrxn bkcjlrxq xscjcxkz cjcxkzzt cjztkz cjzt"
      .split(" ")
      .map((k) => [k, hidden[k] || ""]),
  );
  const flat = new Map<string, AcademicNode>();
  for (const [body] of rawHtml.matchAll(/<li\b[^>]*id=['"]li[\s\S]*?(?=<span\s+id=['"]showKc)/g)) {
    const $ = load(body);
    const title = $("p.title1").first();
    const id = title.attr("id")?.slice(1);
    if (!id || flat.has(id)) continue;
    const read = (name: string) => body.match(new RegExp(name + `=['"]([^'"]*)`))?.[1] || "";
    const earned = Number(title.attr("yxxf")),
      required = Number(title.attr("yqzdxf"));
    const passed = title.attr("sftg") === "1";
    const [creditStatus, creditStatusText] =
      earned < required
        ? ["not_full", "学分未满"]
        : !passed
          ? ["node_failed", "节点未过"]
          : earned === required
            ? ["full", "学分已满"]
            : ["overflow", "学分超出"];
    const codes = hidden["thzt" + id]?.split(",") || [];
    const idx = ["1", "2", "3"].findIndex((k) => codes.includes(k)) + 1;
    const name = title
      .text()
      .split(/\$\.i18n|要求学分|获得学分/)[0]
      .replace(/["+]/g, "")
      .trim();
    flat.set(id, {
      id,
      parentId: read("fxfyqjd_id"),
      name: name || id,
      earnedCredit: earned.toFixed(1),
      requiredCredit: required.toFixed(1),
      passed,
      creditStatus,
      creditStatusText,
      substituteStatus: ["none", "external_course", "internal_course", "node"][idx],
      substituteStatusText: ["", "校外课程替代节点", "校内课程替代节点", "节点替代"][idx],
      courseSource: read("jdkcsx"),
      isLeaf: read("sfmjd") === "1",
      courses: [],
      children: [],
    });
  }
  const nodes: AcademicNode[] = [];
  for (const node of flat.values()) (flat.get(node.parentId)?.children || nodes).push(node);
  if (!nodes.length && !params.xh_id) throw new ApiError("无法解析学业情况", "parse_error", 502);
  const serverGpa = rawHtml.match(/name=['"]showGpa['"][\s\S]*?color:\s*red[^>]*>\s*([\d.]+)/)?.[1] || "";
  const counts = (key: string) =>
    [...(rawHtml.split(key)[1] || "").matchAll(/&nbsp;(\d+)/g)].map((m) => +m[1]);
  const [
    planTotalCourses = 0,
    planPassedCourses = 0,
    planFailedCourses = 0,
    planUnstartedCourses = 0,
    planStudyingCourses = 0,
  ] = counts("计划总课程");
  const [outsidePassedCourses = 0, outsideFailedCourses = 0] = counts("计划外");
  return {
    nodes,
    flat,
    params,
    rawHtml,
    updatedAt: Date.now() / 1000,
    summary: {
      serverGpa,
      planTotalCourses,
      planPassedCourses,
      planFailedCourses,
      planUnstartedCourses,
      planStudyingCourses,
      outsidePassedCourses,
      outsideFailedCourses,
    },
  };
}
export class Academic {
  private page?: ReturnType<typeof parseAcademic>;
  private courses = new Map<string, Row[]>();
  private grades?: Row[];
  constructor(
    private http: Transport,
    private student: string,
  ) {}
  async status(p: Progress, refresh: boolean, full: boolean) {
    if (!this.page || refresh) {
      this.page = parseAcademic(
        await this.http.request("/xsxy/xsxyqk_cxXsxyqkIndex.html?gnmkdm=N105515&layout=default", p.signal),
      );
      this.courses.clear();
      this.grades = undefined;
    }
    const { flat, ...data } = this.page;
    if (full) {
      const leaves = [...flat.values()].filter((n) => n.isLeaf);
      for (const [i, node] of leaves.entries()) {
        await p.checkpoint();
        p.report(node.name, i, leaves.length);
        await this.node(p.signal, node.id);
      }
    }
    return {
      ...data,
      rawDetailJson: [...this.courses].map(([nodeId, response]) => ({
        nodeId,
        nodeName: flat.get(nodeId)?.name,
        response,
      })),
    };
  }
  async node(signal: AbortSignal, id: string, force = false) {
    const node = this.page?.flat.get(id);
    if (!node || !this.page) throw new ApiError("请先加载学业情况");
    if (!force && this.courses.has(id)) return node.courses;
    const extra = ["qtkcxfyq", "cxcyqkxfyq"].includes(id);
    const suffix = extra || node.courseSource === "1" ? "" : "F";
    const body = {
      fromXh_id: "",
      xfyqjd_id: id,
      xh_id: this.page.params.xh_id,
      ...(extra ? this.page.params : {}),
    };
    const rows = await this.http.json<Row[]>(
      `/xsxy/xsxyqk_cxJxzxjhxfyq${suffix}Kcxx.html?gnmkdm=N105515`,
      signal,
      body,
    );
    node.courses = rows.map(course);
    this.courses.set(id, rows);
    return node.courses;
  }
  async gpa(signal: AbortSignal) {
    if (!this.grades) {
      const data = await this.http.json<{ items: Row[] }>(
        "/xsxy/xsxyqk_cxKczxAllIndex.html?doType=query&gnmkdm=N105515",
        signal,
        {
          xh_id: this.page?.params.xh_id || this.student,
          _search: "false",
          nd: String(Date.now()),
          "queryModel.showCount": "15",
          "queryModel.currentPage": "1",
          "queryModel.sortName": " ",
          "queryModel.sortOrder": "asc",
          time: "0",
        },
      );
      this.grades = data.items.map((i) => ({
        gpa: i.gpa,
        credits: i.hdxf,
        courseNatureCode: i.kcxzdm,
        courseNature: i.kcxzmc,
        year: i.year,
      }));
    }
    return this.grades;
  }
}
