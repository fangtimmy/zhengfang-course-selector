import { parseSlots } from "./parse";
import { load } from "cheerio";
import { ApiError, type Progress } from "../jobs";
import type { Row, Transport } from "./http";

const page = "/xsxk/tjxkyzb_cxXkResultTjxkYzb.html?gnmkdm=N253520&layout=default";
const queryPath = "/xsxk/tjxkyzb_cxXkResultTjxkYzb.html?doType=query&gnmkdm=N253520";

function optionsFrom(html: string) {
  const $ = load(html);
  const choices = (id: string) =>
    $("#" + id + " option")
      .toArray()
      .flatMap((el) => {
        const value = $(el).attr("value")?.trim();
        const label = $(el).text().trim();
        return value && label ? [{ value, label }] : [];
      });
  const years = choices("xkxnm");
  const terms = choices("xkxqm");
  if (!years.length || !terms.length) throw new ApiError("无法读取教材预订学期选项", "parse_error", 502);
  return {
    years,
    terms,
    year: String($("#xkxnm").val() || years[0].value),
    term: String($("#xkxqm").val() || terms[0].value),
  };
}
export type TextbookOptions = ReturnType<typeof optionsFrom>;

function value(row: Row, ...keys: string[]) {
  for (const key of keys) {
    const entry = row[key];
    if (entry != null && String(entry).trim()) return String(entry).trim();
  }
  return "";
}

function parseRow(row: Row) {
  const name = value(row, "kcmc", "KCMC", "jcmc", "JCMC", "kch", "KCH");
  if (!name) throw new ApiError("无法识别教材预订中的课程", "parse_error", 502);
  const statusText = value(row, "zdzt", "ZDZT", "ydzt", "YDZT", "ydbjmc", "YDBJMC");
  const bookInfo = value(row, "jcxx", "JCXX")
    .split("/")
    .map((part) => part.trim());
  const timeText = value(row, "sksj", "SKSJ").replace(/<br\s*\/?>/gi, ", ");
  const teacher = value(row, "jsxx", "JSXX")
    .split(";")
    .map((person) => person.split("/")[1]?.trim())
    .filter(Boolean)
    .join("、");
  return {
    id: value(row, "jxb_id", "JXB_ID"),
    selectedAt: value(row, "xksj", "XKSJ"),
    courseType: value(row, "kcxzmc", "KCXZMC"),
    courseCode: value(row, "kch", "KCH", "kch_id", "KCH_ID"),
    name,
    credits: value(row, "xf", "XF"),
    teacher: value(row, "jsxm", "JSXM", "xm", "XM") || teacher,
    location: value(row, "jxdd", "JXDD", "cdmc", "CDMC"),
    section: value(row, "jxbmc", "JXBMC", "jxbh", "JXBH"),
    timeText,
    slots: parseSlots(timeText),
    status: { domain: "textbooks" as const, code: statusText, label: statusText || "未知" },
    textbook: {
      name: bookInfo[0] || value(row, "jcmc", "JCMC"),
      author: bookInfo[1] || value(row, "zz", "ZZ"),
      publisher: bookInfo[2] || value(row, "cbs", "CBS"),
      edition: bookInfo[3] || "",
      isbn: value(row, "isbn", "ISBN", "isbn13", "ISBN13"),
      price: value(row, "dj", "DJ", "jcdj", "JCDJ"),
      quantity: value(row, "ydsl", "YDSL", "sl", "SL"),
      reservationTime: value(row, "yysj", "YYSJ", "yydsj", "YYDSJ"),
    },
  };
}

export class Textbooks {
  private cachedOptions?: TextbookOptions;
  private results = new Map<string, { entries: ReturnType<typeof parseRow>[]; updatedAt: number }>();

  constructor(private http: Transport) {}

  async options(p: Progress, refresh = false) {
    if (this.cachedOptions && !refresh) return this.cachedOptions;
    p.report("正在加载教材预订学期");
    return (this.cachedOptions = optionsFrom(await this.http.request(page, p.signal)));
  }

  async query(p: Progress, year: string, term: string, refresh = false) {
    const key = JSON.stringify([year, term]);
    const cached = this.results.get(key);
    if (cached && !refresh) return cached;
    const pageSize = 50;
    const rows: Row[] = [];
    let currentPage = 1;
    let total = Number.POSITIVE_INFINITY;
    while (rows.length < total) {
      await p.checkpoint();
      p.report("正在读取教材预订记录", rows.length, Number.isFinite(total) ? total : undefined);
      const data = await this.http.json<{ items?: Row[]; totalResult?: number; total?: number }>(
        queryPath,
        p.signal,
        {
          xkxnm: year,
          xkxqm: term,
          _search: "false",
          nd: String(Date.now()),
          "queryModel.showCount": String(pageSize),
          "queryModel.currentPage": String(currentPage),
          "queryModel.sortName": " ",
          "queryModel.sortOrder": "asc",
          time: "0",
        },
      );
      if (!Array.isArray(data?.items)) throw new ApiError("教材预订数据格式异常", "parse_error", 502);
      rows.push(...data.items);
      total = Number(data.totalResult ?? data.total ?? rows.length);
      if (!data.items.length || rows.length >= total) break;
      currentPage += 1;
    }
    const result = { entries: rows.map(parseRow), updatedAt: Date.now() };
    this.results.set(key, result);
    return result;
  }
}
