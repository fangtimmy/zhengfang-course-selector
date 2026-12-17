import type { Candidate } from "./workspace";
import type { Timetable } from "../client/parse";
import { compile, mask, type Rule, type RuleDocument } from "./rules";

export interface Input {
  candidates: Candidate[];
  table: Timetable;
  rules: RuleDocument;
  maxSolutions: number;
  timeBudgetMs: number;
}
type Section = Candidate["classes"][number] & { mask: bigint; margin: number | null };
type Picked = { course: Candidate; cls: Section };
function blocked(c: Candidate, cls: Section, rules: Rule[]) {
  if (c.pinnedClassNos.length && !c.pinnedClassNos.includes(cls.classNo)) return "不在锁定的教学班内";
  for (const rule of rules) {
    if (rule.type === "avoid_slots" && rule.cells & cls.mask) return "命中避开时段规则";
    if (
      rule.type === "capacity_min" &&
      rule.p.minimum != null &&
      (cls.margin == null || cls.margin < rule.p.minimum)
    )
      return "教学班余量不足";
    if (rule.type.endsWith("_filter") && rule.hit(cls) < Number(Boolean(rule.p.prefer?.length)))
      return rule.label + "不满足";
  }
  return "";
}
function metrics(picks: Picked[], fixed: Timetable["entries"]) {
  const days = Array.from({ length: 7 }, () => new Set<number>());
  for (const entry of [...fixed, ...picks.map((i) => i.cls)])
    for (const [, d, p] of entry.slots) days[d - 1].add(p);
  const gaps = days.reduce((sum, d) => sum + (d.size ? Math.max(...d) - Math.min(...d) + 1 - d.size : 0), 0);
  return {
    credits: +picks.reduce((sum, i) => sum + i.course.credits, 0).toFixed(2),
    courseCount: picks.length,
    gaps,
    dayCounts: days.map((d) => d.size),
    freeDays: days.filter((d) => !d.size).length,
    earlyCount: picks.filter((i) => i.cls.slots.some((s) => s[2] <= 2)).length,
    lateCount: picks.filter((i) => i.cls.slots.some((s) => s[2] >= 11)).length,
    currentHits: picks.filter((i) => i.cls.currentStatus).length,
    margin: picks.reduce((n, i) => n + Math.min(10, Math.max(0, i.cls.margin ?? 5)), 0),
  };
}
type Metrics = ReturnType<typeof metrics>;
function preference(rule: Rule, picks: Picked[], m: Metrics) {
  const { type, p, lower, upper } = rule;
  const count = (test: (c: Section) => boolean) => picks.filter(({ cls }) => test(cls)).length;
  const result = (score: number, text: string) => ({ score, text, id: rule.id });
  switch (type) {
    case "credits": {
      const score =
        lower == null && upper == null
          ? m.credits
          : Math.min(0, m.credits - (lower ?? 0), (upper ?? Infinity) - m.credits);
      return result(+score.toFixed(2), m.credits + " 学分");
    }
    case "prefer_free_slots": {
      const n = count((c) => !!(c.mask & rule.cells));
      return result(-n, `占用 ${n} 门`);
    }
    case "avoid_selected": {
      const n = rule.occupied.filter((o) => picks.some((i) => !!(i.cls.mask & o))).length;
      return result(-n, `冲突 ${n} 门`);
    }
    case "free_days": {
      const n = p.days?.length ? p.days.filter((d) => !m.dayCounts[d - 1]).length : m.freeDays;
      return result(n, `空闲 ${n} 天`);
    }
    case "compact":
      return result(-m.gaps, `空档 ${m.gaps} 节`);
    case "fewer_courses":
      return result(-m.courseCount, `${m.courseCount} 门`);
    case "keep_current": {
      const n = count((c) => !!c.currentStatus && !!p.statuses?.includes(c.currentStatus));
      return result(n, `保留 ${n} 门`);
    }
    case "capacity": {
      const min = p.minimum;
      if (min != null) {
        const n = count((c) => c.margin == null || c.margin < min);
        return result(-n, `未达标 ${n} 门`);
      }
      const margins = picks.flatMap((i) => (i.cls.margin === null ? [] : [Math.max(0, i.cls.margin)]));
      const avg = margins.length ? +(margins.reduce((a, b) => a + b, 0) / margins.length).toFixed(2) : 0;
      return result(avg, margins.length ? `平均 ${avg} 人` : "暂无余量数据");
    }
    default: {
      const preferred = count((c) => rule.hit(c) > 0),
        avoided = count((c) => rule.hit(c) < 0);
      return result(preferred - avoided, `优先 ${preferred} 门 · 回避 ${avoided} 门`);
    }
  }
}
interface Solution {
  picks: Picked[];
  metrics: Metrics;
  signature: string;
  preferences: ReturnType<typeof preference>[];
}
function compare(a: Solution, b: Solution) {
  for (const [i, item] of a.preferences.entries()) {
    const diff = b.preferences[i].score - item.score;
    if (diff) return diff;
  }
  return (
    b.metrics.credits - a.metrics.credits ||
    b.metrics.courseCount - a.metrics.courseCount ||
    a.signature.localeCompare(b.signature) ||
    b.metrics.currentHits - a.metrics.currentHits ||
    b.metrics.margin - a.metrics.margin
  );
}
function visible({ mask: _, ...section }: Section) {
  return { ...section, isCurrent: !!section.currentStatus };
}

export function solve(input: Input) {
  const started = performance.now();
  const { table, candidates, maxSolutions, timeBudgetMs } = input;
  const existing = table.entries.filter((e) => !candidates.some((c) => c.kchId === e.kchId));
  const hard = compile(input.rules, existing).filter((r) => r.kind === "hard");
  const enabled = (type: string) => hard.some((r) => r.type === type);
  const conflict = enabled("no_conflict"),
    required = enabled("one_class_per_course");
  const fixed = existing.filter((e) =>
    hard.some(
      (r) => r.type === "include_selected" && r.p.statuses?.includes(e.sxbj === "1" ? "selected" : "pending"),
    ),
  );
  const occupied = mask(fixed.flatMap((e) => e.slots));
  const limits = hard.filter((r) => r.type === "credit_cap");
  const min = Math.max(0, ...limits.map((r) => r.lower ?? 0)),
    max = Math.min(Infinity, ...limits.map((r) => r.upper ?? Infinity));
  const pool = candidates
    .map((course) => {
      const excluded = [] as { classNo: string; classLabel: string; reason: string }[];
      const classes = course.classes.flatMap((item) => {
        const margin = Number(item.capacity) - Number(item.selectedCount);
        const cls = { ...item, mask: mask(item.slots), margin: Number.isFinite(margin) ? margin : null };
        const reason = blocked(course, cls, hard) || (cls.mask & occupied ? "与当前课表冲突" : "");
        if (!reason) return [cls];
        excluded.push({ classNo: cls.classNo, classLabel: cls.classLabel, reason });
        return [];
      });
      return { course, classes, excluded, must: required && course.required };
    })
    .sort(
      (a, b) =>
        a.classes.length - b.classes.length ||
        b.course.credits - a.course.credits ||
        a.course.key.localeCompare(b.course.key),
    );
  let nodes = 0,
    truncated = false;
  const solutions: Solution[] = [];
  const picks: Picked[] = [];
  const deadline = started + timeBudgetMs;
  function visit(index: number, busy: bigint, credits: number, omit?: string): boolean {
    if (performance.now() >= deadline || solutions.length >= maxSolutions) {
      truncated = true;
      return false;
    }
    if (credits > max + 1e-9) return false;
    if (index === pool.length) {
      if (credits + 1e-9 < min) return false;
      if (omit) return true;
      const signature = JSON.stringify(picks.map(({ course, cls }) => [course.key, cls.mask.toString(36)]));
      solutions.push({ picks: [...picks], metrics: metrics(picks, fixed), signature, preferences: [] });
      return false;
    }
    let floor = credits,
      ceiling = credits;
    for (let i = index; i < pool.length; i++) {
      const next = pool[i];
      if (next.course.key === omit) continue;
      ceiling += next.course.credits;
      if (!next.must) continue;
      floor += next.course.credits;
      if (!next.classes.some((cls) => !(busy & cls.mask))) return false;
    }
    if (floor > max + 1e-9 || ceiling + 1e-9 < min) return false;
    const { course, classes, must } = pool[index];
    if (course.key === omit) return visit(index + 1, busy, credits, omit);
    for (const cls of classes) {
      nodes++;
      if (cls.mask & busy) continue;
      picks.push({ course, cls });
      const found = visit(index + 1, conflict ? busy | cls.mask : busy, credits + course.credits, omit);
      picks.pop();
      if (found || truncated) return found;
    }
    return !must && visit(index + 1, busy, credits, omit);
  }
  visit(0, occupied, 0);
  const blockedCourses = pool
    .filter((c) => c.must && !c.classes.length)
    .map(({ course, excluded }) => ({
      courseKey: course.key,
      courseName: course.courseName,
      detail: excluded[0]?.reason || "无可用教学班",
    }));
  const removableCourses: { courseKey: string; courseName: string }[] = [];
  if (!solutions.length && pool.length > 1)
    for (const { course, must } of pool) {
      if (truncated || removableCourses.length === 5) break;
      if (must && visit(0, occupied, 0, course.key))
        removableCourses.push({ courseKey: course.key, courseName: course.courseName });
    }
  let families: { solution: Solution; count: number }[] = [];
  function page(offset: number) {
    if (offset > families.length) throw new Error("方案起始位置无效");
    return families.slice(offset, offset + 20).map(({ solution, count }, i) => {
      const { picks, metrics, preferences } = solution;
      const explanations: Record<
        string,
        { classLabel: string; classNo: string; reason: string; selected?: boolean }[]
      > = {};
      const skipped: { courseKey: string; courseName: string; credits: number }[] = [];
      const items = pool.flatMap(({ course, classes, excluded, must }) => {
        const { key: courseKey, courseName, credits, kchId, categoryId } = course;
        const chosen = picks.find((item) => item.course === course)?.cls;
        const others = picks.filter((item) => item.course !== course);
        const alternates: Section[] = [];
        explanations[courseKey] = classes.map((cls) => {
          const clash = others.find((i) => i.cls.mask & cls.mask);
          const selected = cls === chosen;
          if (!selected && !clash) alternates.push(cls);
          const reason = selected
            ? "已选入方案"
            : clash
              ? `与方案内《${clash.course.courseName}》冲突`
              : "可作为备选";
          return { classLabel: cls.classLabel, classNo: cls.classNo, reason, selected };
        });
        explanations[courseKey].push(...excluded);
        if (!chosen) {
          skipped.push({ courseKey, courseName, credits });
          return [];
        }
        alternates.sort((a, b) => (b.margin ?? 0) - (a.margin ?? 0));
        return [
          {
            ...visible(chosen),
            courseKey,
            courseName,
            credits,
            kchId,
            categoryId,
            required: must,
            alternateCount: alternates.length,
            alternates: alternates.map(visible),
          },
        ];
      });
      const warnings: string[] = [];
      if (!conflict) warnings.push("已允许时间重叠");
      if (!required) warnings.push("所有候选课程均可跳过");
      if (pool.some((c) => c.course.stale)) warnings.push("教学班数据已超过 10 分钟，余量可能已变化");
      for (const entry of existing)
        if (picks.some((i) => i.cls.mask & mask(entry.slots))) warnings.push("与课表冲突 · " + entry.name);
      for (const item of items)
        if (!item.isCurrent && item.margin != null && item.margin <= 0)
          warnings.push(item.courseName + " 暂无余量");
      const first = families[0].solution.picks;
      const diffFromBest = pool.filter(
        (c) =>
          first.find((p) => p.course === c.course)?.cls.mask !==
          picks.find((p) => p.course === c.course)?.cls.mask,
      ).length;
      return {
        index: i + offset,
        items,
        skipped,
        explanations,
        metrics,
        preferences,
        warnings,
        diffFromBest,
        variantCount: count,
        credits: metrics.credits,
        courseCount: metrics.courseCount,
        score: preferences.map((p) => p.score),
      };
    });
  }
  function rank(rules: RuleDocument, start = performance.now()) {
    const soft = compile(rules, existing).filter((r) => r.kind === "soft");
    const unique = new Map<string, { solution: Solution; count: number }>();
    for (const solution of solutions) {
      solution.preferences = soft.map((rule) => preference(rule, solution.picks, solution.metrics));
      const prev = unique.get(solution.signature);
      if (!prev) unique.set(solution.signature, { solution, count: 1 });
      else {
        prev.count++;
        if (compare(solution, prev.solution) < 0) prev.solution = solution;
      }
    }
    families = [...unique.values()].sort((a, b) => compare(a.solution, b.solution));
    return {
      planId: crypto.randomUUID(),
      rules,
      plans: page(0),
      totalSolutions: solutions.length,
      totalFamilies: families.length,
      truncated,
      nodes,
      solveMs: Math.round(performance.now() - start),
      analysis: { blockedCourses, removableCourses },
      infeasibleReason: solutions.length
        ? ""
        : truncated
          ? "搜索达到上限，尚未找到可行方案"
          : "无法同时满足当前硬规则",
    };
  }
  return { page, rank, initial: rank(input.rules, started) };
}
export type Ranking = ReturnType<typeof solve>["initial"];
