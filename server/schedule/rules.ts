import { ApiError } from "../jobs";
import { z } from "zod";
import { catalog } from "./catalog";
import { ranges, type Slot, type Timetable } from "../client/parse";

const integer = z.number().int().positive();
const number = z
  .preprocess((v) => (v === "" ? null : v), z.coerce.number().nonnegative().nullable())
  .optional();
const params = z.object({
  min: number,
  max: number,
  target: number,
  minimum: number,
  statuses: z.array(z.enum(["selected", "pending"])).optional(),
  prefer: z.array(z.string()).optional(),
  avoid: z.array(z.string()).optional(),
  days: z.array(integer.max(7)).optional(),
  cells: z.array(z.tuple([integer.max(7), integer.max(13)])).optional(),
  weeks: z.string().optional(),
});
export const ruleDocument = z.object({
  rules: z
    .array(
      z.object({
        id: z.string().min(1),
        type: z.enum(catalog.map((s) => s.type)),
        enabled: z.boolean().default(true),
        params: params.default({}),
      }),
    )
    .max(100),
});
export type RuleDocument = z.infer<typeof ruleDocument>;
export const specs = new Map(catalog.map((spec) => [spec.type, spec]));
export function normalize(doc: RuleDocument) {
  const ids = new Set<string>();
  const rules = doc.rules.map((rule) => {
    if (ids.has(rule.id)) throw new ApiError("排课规则 ID 重复");
    ids.add(rule.id);
    const p = params.parse({ ...specs.get(rule.type)!.defaults, ...rule.params });
    for (const key of ["prefer", "avoid"] as const) {
      if (p[key]) p[key] = [...new Set(p[key].map((v) => v.trim()).filter(Boolean))];
    }
    if (p.min != null && p.max != null && p.min > p.max) throw new ApiError("最低学分超过上限");
    if (p.weeks && !["all", "odd", "even"].includes(p.weeks) && !ranges(p.weeks, 19).length)
      throw new ApiError("无效周次");
    return { ...rule, params: p };
  });
  return { rules };
}
export function mask(slots: Slot[]) {
  let value = 0n;
  for (const [w, d, p] of slots)
    if (w >= 1 && w <= 19 && d >= 1 && d <= 7 && p >= 1 && p <= 13)
      value |= 1n << BigInt(((w - 1) * 7 + d - 1) * 13 + p - 1);
  return value;
}
export const status = (entry: { sxbj: string }) =>
  entry.sxbj === "1" ? ("selected" as const) : ("pending" as const);
export function compile(doc: RuleDocument, entries: Timetable["entries"]) {
  return doc.rules
    .filter((r) => r.enabled)
    .map(({ type, params: p, id }) => {
      const spec = specs.get(type)!;
      const weeks = p.weeks || "all";
      const weekList = ["odd", "even", "all"].includes(weeks)
        ? ranges("1-19", 19).filter((w) => weeks === "all" || w % 2 === Number(weeks === "odd"))
        : ranges(weeks, 19);
      const cells = mask(weekList.flatMap((w) => (p.cells || []).map(([d, t]): Slot => [w, d, t])));
      const occupied = entries.filter((e) => p.statuses?.includes(status(e))).map((e) => mask(e.slots));
      const field = type.startsWith("teacher_")
        ? "teacherName"
        : type.startsWith("location_")
          ? "location"
          : "courseProperty";
      function matches(value: string, choices: string[] = []) {
        return choices.some((v) => (field === "courseProperty" ? value === v : value.includes(v)));
      }
      return {
        type,
        id,
        p,
        kind: spec.kind,
        label: spec.label,
        cells,
        occupied,
        lower: p.target ?? p.min,
        upper: p.target ?? p.max,
        hit: (cls: Record<typeof field, string>) =>
          matches(cls[field], p.avoid) ? -1 : matches(cls[field], p.prefer) ? 1 : 0,
      };
    });
}
export type Rule = ReturnType<typeof compile>[number];
