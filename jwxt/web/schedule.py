"""自动排课：候选池、规则求值、方案枚举与执行。

设计要点（与 docs 中的讨论一致）：
- 冲突判定按 (周, 日, 节) 单元格做位运算，单双周/部分周天然不冲突。
- 默认硬规则：不冲突、每门课恰好一个班、学分上限；约束把搜索空间从
  「每个教学班选/不选」(2^N) 压缩成「每门课挑一个班」(Π 班数)。
- 软规则按 tier 分层，层间字典序比较，层内加权求和。
- 结果按「用户可感知的差异」归族去重（时段+老师+教室），避免同一张课表
  因为班级号不同被当成不同方案。
"""

from __future__ import annotations

import copy
import time

MAX_WEEK = 19
MAX_DAY = 7
MAX_JIECI = 13
CELLS_PER_WEEK = MAX_DAY * MAX_JIECI
TOTAL_CELLS = MAX_WEEK * CELLS_PER_WEEK

WEEKDAY_LABELS = {1: "周一", 2: "周二", 3: "周三", 4: "周四", 5: "周五", 6: "周六", 7: "周日"}

# 规则目录：内置规则和用户可加的规则在同一张表里，kind 只是规则的属性。
# builtin=True 的规则默认存在、不能删除，但可以关闭或改参数。
RULE_CATALOG = [
    {
        "type": "no_conflict",
        "label": "不与已排课程冲突",
        "kind": "hard",
        "builtin": True,
        "defaults": {},
        "params": [],
        "hint": "同一时间格最多一门课；关掉后允许时间重叠",
    },
    {
        "type": "one_class_per_course",
        "label": "每门课恰好一个教学班",
        "kind": "hard",
        "builtin": True,
        "defaults": {},
        "params": [],
        "hint": "关掉后每门课可以不选，方案数会明显变多",
    },
    {
        "type": "include_selected",
        "label": "把当前课表当作占用",
        "kind": "hard",
        "builtin": True,
        "defaults": {},
        "params": [],
        "hint": "关掉后相当于从零重排整张课表",
    },
    {
        "type": "credit_cap",
        "label": "学分上限",
        "kind": "hard",
        "builtin": True,
        "defaults": {"max": None},
        "params": [{"key": "max", "kind": "number", "label": "上限学分（空=不限制）"}],
        "hint": "同一门课换班不改变学分，所以这条只做入口校验",
    },
    {
        "type": "avoid_slots",
        "label": "避开时段",
        "kind": "hard",
        "defaults": {"days": [], "periods": [1, 2], "weeks": "all"},
        "params": [
            {"key": "days", "kind": "weekdays", "label": "星期"},
            {"key": "periods", "kind": "periods", "label": "节次"},
            {"key": "weeks", "kind": "weeks", "label": "周次"},
        ],
        "hint": "命中这些时间格的教学班直接排除",
    },
    {
        "type": "day_forbid",
        "label": "整天不排课",
        "kind": "hard",
        "defaults": {"days": []},
        "params": [{"key": "days", "kind": "weekdays", "label": "不排课的星期"}],
        "hint": "命中的星期任何课都不排",
    },
    {
        "type": "teacher_allow",
        "label": "只选指定教师",
        "kind": "hard",
        "defaults": {"names": []},
        "params": [{"key": "names", "kind": "textList", "label": "教师"}],
        "hint": "任教老师不在名单里的教学班全部排除",
    },
    {
        "type": "teacher_avoid",
        "label": "排除指定教师",
        "kind": "hard",
        "defaults": {"names": []},
        "params": [{"key": "names", "kind": "textList", "label": "教师"}],
        "hint": "任教老师命中名单的教学班排除",
    },
    {
        "type": "location_avoid",
        "label": "排除上课地点",
        "kind": "hard",
        "defaults": {"keywords": []},
        "params": [{"key": "keywords", "kind": "textList", "label": "地点关键词"}],
        "hint": "上课地点包含关键词的教学班排除",
    },
    {
        "type": "property_avoid",
        "label": "排除课程性质",
        "kind": "hard",
        "defaults": {"values": []},
        "params": [{"key": "values", "kind": "textList", "label": "课程性质"}],
        "hint": "课程性质命中名单的教学班排除",
    },
    {
        "type": "no_early",
        "label": "避开早八",
        "kind": "soft",
        "defaults": {"periods": [1, 2]},
        "params": [{"key": "periods", "kind": "periods", "label": "节次"}],
        "tier": 1,
        "weight": 1.0,
    },
    {
        "type": "no_late",
        "label": "避开晚课",
        "kind": "soft",
        "defaults": {"periods": [11, 12, 13]},
        "params": [{"key": "periods", "kind": "periods", "label": "节次"}],
        "tier": 1,
        "weight": 0.7,
    },
    {
        "type": "avoid_days",
        "label": "少排某天",
        "kind": "soft",
        "defaults": {"days": []},
        "params": [{"key": "days", "kind": "weekdays", "label": "尽量少排的星期"}],
        "tier": 2,
        "weight": 0.6,
    },
    {
        "type": "free_days",
        "label": "空出整天",
        "kind": "soft",
        "defaults": {"days": []},
        "params": [{"key": "days", "kind": "weekdays", "label": "想空出的星期"}],
        "tier": 2,
        "weight": 0.9,
    },
    {
        "type": "credits",
        "label": "学分优先",
        "kind": "soft",
        "defaults": {"target": None},
        "params": [{"key": "target", "kind": "number", "label": "目标学分（空=越多越好）"}],
        "tier": 2,
        "weight": 0.6,
    },
    {
        "type": "teacher_preference",
        "label": "教师优先/回避",
        "kind": "soft",
        "defaults": {"prefer": [], "avoid": []},
        "params": [
            {"key": "prefer", "kind": "textList", "label": "优先教师"},
            {"key": "avoid", "kind": "textList", "label": "回避教师"},
        ],
        "tier": 3,
        "weight": 0.5,
    },
    {
        "type": "compact",
        "label": "紧凑（少空档）",
        "kind": "soft",
        "defaults": {},
        "params": [],
        "tier": 3,
        "weight": 0.5,
    },
    {
        "type": "capacity",
        "label": "余量优先（好抢）",
        "kind": "soft",
        "defaults": {},
        "params": [],
        "tier": 3,
        "weight": 0.6,
    },
    {
        "type": "keep_current",
        "label": "保留当前教学班",
        "kind": "soft",
        "defaults": {},
        "params": [],
        "tier": 3,
        "weight": 0.4,
    },
    {
        "type": "fewer_courses",
        "label": "门数更少",
        "kind": "soft",
        "defaults": {},
        "params": [],
        "tier": 3,
        "weight": 0.4,
    },
]

RULE_TYPES = {rule["type"]: rule for rule in RULE_CATALOG}
CORE_RULE_TYPES = {
    "no_conflict",
    "one_class_per_course",
    "include_selected",
    "credit_cap",
}


def rule_kind(rule_type: str) -> str:
    spec = RULE_TYPES.get(rule_type) or {}
    return spec.get("kind") or "hard"


def rule_list(rules) -> list:
    """统一取规则列表；旧格式（hardRules/softRules）由 _normalize_schedule_rules 迁移。"""
    if isinstance(rules, dict):
        listed = rules.get("rules")
        if isinstance(listed, list):
            return [item for item in listed if isinstance(item, dict)]
    return []


def rules_rule_enabled(rules, rule_type: str) -> bool:
    for rule in rule_list(rules):
        if rule.get("type") == rule_type and rule.get("enabled", True):
            return True
    return False


def make_rule(rule_type: str, rid: str | None = None, enabled: bool = True, params=None):
    spec = RULE_TYPES[rule_type]
    rule = {
        "id": rid or f"{'rule' if spec.get('builtin') else spec['kind']}-{rule_type}",
        "type": rule_type,
        "enabled": enabled,
        "params": copy.deepcopy(spec.get("defaults") or {}),
    }
    if params:
        rule["params"].update(params)
    if spec["kind"] == "soft":
        rule["tier"] = int(spec.get("tier", 2))
        rule["weight"] = float(spec.get("weight", 0.5))
    return rule


DEFAULT_RULES = {
    "rules": [
        make_rule("no_conflict"),
        make_rule("one_class_per_course"),
        make_rule("include_selected"),
        make_rule("credit_cap"),
        make_rule("no_early"),
        make_rule("no_late"),
        make_rule("free_days"),
        make_rule("credits"),
        make_rule("compact"),
        make_rule("capacity"),
        make_rule("keep_current"),
    ]
}


def schedule_cell_mask(slots) -> int:
    """把 [(周, 日, 节), ...] 转成 1729 bit 的整数位图。"""
    mask = 0
    for slot in slots or []:
        try:
            week, day, jieci = int(slot[0]), int(slot[1]), int(slot[2])
        except Exception:
            continue
        if not (1 <= week <= MAX_WEEK and 1 <= day <= MAX_DAY and 1 <= jieci <= MAX_JIECI):
            continue
        mask |= 1 << ((week - 1) * CELLS_PER_WEEK + (day - 1) * MAX_JIECI + (jieci - 1))
    return mask


def _mask_cells(mask: int, limit: int = 6):
    cells = []
    index = 0
    while mask and index < TOTAL_CELLS and len(cells) < limit:
        if mask & 1:
            week = index // CELLS_PER_WEEK + 1
            rest = index % CELLS_PER_WEEK
            cells.append((week, rest // MAX_JIECI + 1, rest % MAX_JIECI + 1))
        mask >>= 1
        index += 1
    return cells


def _format_mask_cells(mask: int, limit: int = 4) -> str:
    cells = _mask_cells(mask, limit)
    if not cells:
        return ""
    text = "、".join(
        f"{WEEKDAY_LABELS[day]}第{jieci}节(第{week}周)" for week, day, jieci in cells
    )
    total = bin(mask).count("1")
    if total > len(cells):
        text += f" 等 {total} 个时间格"
    return text


def weeks_from_spec(spec) -> list[int]:
    text = str(spec or "all").strip().lower()
    if text in ("", "all", "*"):
        return list(range(1, MAX_WEEK + 1))
    if text in ("odd", "单", "单周"):
        return [week for week in range(1, MAX_WEEK + 1) if week % 2 == 1]
    if text in ("even", "双", "双周"):
        return [week for week in range(1, MAX_WEEK + 1) if week % 2 == 0]
    weeks = []
    for part in text.replace("，", ",").split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            start, _, end = part.partition("-")
            try:
                weeks.extend(range(int(start), int(end) + 1))
            except ValueError:
                continue
        else:
            try:
                weeks.append(int(part))
            except ValueError:
                continue
    return sorted({week for week in weeks if 1 <= week <= MAX_WEEK}) or list(
        range(1, MAX_WEEK + 1)
    )


def avoid_rule_mask(rule: dict) -> int:
    """避开时段规则 -> 单元格位图。支持多星期、多节次、周次表达式。"""
    days = []
    for value in rule.get("days") or []:
        try:
            day = int(value)
        except Exception:
            continue
        if 1 <= day <= MAX_DAY:
            days.append(day)
    periods = []
    for value in rule.get("periods") or []:
        try:
            jieci = int(value)
        except Exception:
            continue
        if 1 <= jieci <= MAX_JIECI:
            periods.append(jieci)
    weeks = weeks_from_spec(rule.get("weeks"))
    mask = 0
    for week in weeks:
        for day in days:
            for jieci in periods:
                mask |= 1 << (
                    (week - 1) * CELLS_PER_WEEK + (day - 1) * MAX_JIECI + (jieci - 1)
                )
    return mask


def _to_float(value, default=0.0) -> float:
    try:
        return float(value)
    except Exception:
        return default


def _class_label(class_no, jxb_id="") -> str:
    """教学班显示名：正方有时不给班号，只能拿到 32 位 jxb_id，截短便于阅读。"""
    text = str(class_no or "").strip()
    if text and len(text) <= 12:
        return text
    if text:
        return f"…{text[-6:]}"
    fallback = str(jxb_id or "").strip()
    return f"…{fallback[-6:]}" if fallback else "-"


class ScheduleSolver:
    """枚举「每门课挑一个班」的全部可行组合，并按分层软规则排序。"""

    def __init__(
        self,
        courses,
        rules,
        occupied_mask=0,
        max_solutions=20000,
        time_budget_ms=800,
    ):
        self.rules = rules or DEFAULT_RULES
        self.occupied_floor = int(occupied_mask or 0)
        self.max_solutions = max(1, int(max_solutions))
        self.deadline = time.perf_counter() + max(50, int(time_budget_ms)) / 1000.0
        self.enabled_rules = [
            rule for rule in rule_list(self.rules) if rule.get("enabled", True)
        ]
        self.rule_types = {}
        for rule in self.enabled_rules:
            self.rule_types.setdefault(rule.get("type"), []).append(rule)
        # 内置规则也是普通规则，只是关掉会改变搜索本身的行为
        self.check_conflicts = "no_conflict" in self.rule_types
        self.enforce_one_class = "one_class_per_course" in self.rule_types
        self.filter_rules = [
            rule
            for rule in self.enabled_rules
            if rule_kind(rule.get("type")) == "hard"
            and rule.get("type") not in CORE_RULE_TYPES
        ]
        self.avoid_mask = 0
        self.day_forbid_mask = 0
        for rule in self.filter_rules:
            if rule.get("type") == "avoid_slots":
                self.avoid_mask |= avoid_rule_mask(rule.get("params") or {})
            elif rule.get("type") == "day_forbid":
                params = dict(rule.get("params") or {})
                params["periods"] = list(range(1, MAX_JIECI + 1))
                params["weeks"] = "all"
                self.day_forbid_mask |= avoid_rule_mask(params)
        self.disallowed_mask = self.avoid_mask | self.day_forbid_mask
        self.soft_rules = [
            rule
            for rule in self.enabled_rules
            if rule_kind(rule.get("type")) == "soft"
        ]
        self.credit_cap = None
        for rule in self.rule_types.get("credit_cap", []):
            value = (rule.get("params") or {}).get("max")
            if value in ("", None):
                continue
            self.credit_cap = _to_float(value)
        self.courses = []
        self.total_credits = 0.0
        self.nodes = 0
        self.solutions = []
        self.truncated = False
        self.excluded = {}
        self._prepare(courses)

    # ---------- 预处理 ----------

    def _prepare(self, courses):
        prepared = []
        for course in courses:
            credits = _to_float(course.get("credits"))
            self.total_credits += credits
            pinned = {str(item) for item in (course.get("pinnedClassNos") or []) if item}
            current_ids = {
                str(item) for item in (course.get("currentJxbIds") or []) if item
            }
            current_class_no = str(course.get("currentClassNo") or "")
            classes = []
            excluded = []
            for cls in course.get("classes") or []:
                slots = [
                    [int(slot[0]), int(slot[1]), int(slot[2])]
                    for slot in (cls.get("slots") or [])
                    if len(slot) >= 3
                ]
                mask = schedule_cell_mask(slots)
                class_no = str(cls.get("classNo") or "")
                info = {
                    "classNo": class_no,
                    "mask": mask,
                    "teacherName": str(cls.get("teacherName") or ""),
                    "location": str(cls.get("location") or ""),
                    "property": str(cls.get("courseProperty") or ""),
                }
                reason = ""
                if pinned and class_no not in pinned:
                    reason = "不在锁定的教学班内"
                if not reason:
                    reason = self._hard_block_reason(info)
                if reason:
                    excluded.append({"classNo": class_no, "reason": reason})
                    continue
                capacity = cls.get("capacity")
                selected = cls.get("selectedCount")
                try:
                    margin = int(capacity) - int(selected)
                except Exception:
                    margin = None
                classes.append(
                    {
                        "classNo": class_no,
                        "jxbId": str(cls.get("jxbId") or ""),
                        "doJxbId": str(cls.get("doJxbId") or ""),
                        "current": class_no == current_class_no
                        or str(cls.get("jxbId") or "") in current_ids
                        or str(cls.get("doJxbId") or "") in current_ids,
                        "teacherName": cls.get("teacherName") or "",
                        "location": cls.get("location") or "",
                        "property": cls.get("courseProperty") or "",
                        "sksj": cls.get("sksj") or "",
                        "slots": slots,
                        "mask": mask,
                        "teacherJghId": cls.get("teacherJghId") or "",
                        "capacity": capacity,
                        "selectedCount": selected,
                        "margin": margin,
                        "margin_norm": 0.5
                        if margin is None
                        else max(0.0, min(1.0, margin / 10.0)),
                        "day_cells": sorted({(day, jieci) for _, day, jieci in slots}),
                        "early": any(jieci <= 2 for _, _, jieci in slots),
                        "late": any(jieci >= 11 for _, _, jieci in slots),
                        "signature": (
                            str(cls.get("teacherName") or ""),
                            str(cls.get("location") or ""),
                            tuple(sorted(tuple(slot) for slot in slots)),
                        ),
                    }
                )
            prepared.append(
                {
                    "key": str(course.get("key") or ""),
                    "categoryId": course.get("categoryId"),
                    "kchId": str(course.get("kchId") or ""),
                    "courseName": course.get("courseName") or "",
                    "credits": credits,
                    "required": bool(course.get("required", True)),
                    "optional": not bool(course.get("required", True)),
                    "pinned": bool(pinned),
                    "currentClassNo": str(course.get("currentClassNo") or ""),
                    "classes": classes,
                    "excluded": excluded,
                }
            )
            self.excluded[str(course.get("key") or "")] = excluded
        # MRV：可选班数少的课先排；同数量时学分高的优先（更容易触发上限剪枝）
        self.courses = sorted(
            prepared, key=lambda item: (len(item["classes"]), -item["credits"], item["key"])
        )
        if not self.enforce_one_class:
            # 「每门课恰好一个班」被关掉：所有课都可以不选
            for item in self.courses:
                item["optional"] = True
        self.current_available = sum(
            1
            for item in self.courses
            if item["currentClassNo"]
            and any(cls["current"] for cls in item["classes"])
        )
        if self.credit_cap is not None:
            required_credits = sum(
                item["credits"] for item in self.courses if item["required"]
            )
            if required_credits > self.credit_cap + 1e-9:
                self.infeasible_reason = (
                    f"必修课程合计 {required_credits:.1f} 学分，已超过学分上限 "
                    f"{self.credit_cap:.1f}，请提高上限或把部分课程标记为可放弃"
                )
            else:
                self.infeasible_reason = ""

    # ---------- 求解 ----------

    def _hard_block_reason(self, info: dict) -> str:
        """按用户添加的硬规则判定单个教学班是否被排除。"""
        for rule in self.filter_rules:
            rule_type = rule.get("type")
            params = rule.get("params") or {}
            if rule_type == "avoid_slots":
                if self.avoid_mask and info["mask"] & self.avoid_mask:
                    return "命中避开时段规则"
            elif rule_type == "day_forbid":
                if self.day_forbid_mask and info["mask"] & self.day_forbid_mask:
                    return "命中整天不排课规则"
            elif rule_type == "teacher_allow":
                names = {str(item) for item in params.get("names") or [] if str(item).strip()}
                if names and not any(name in info["teacherName"] for name in names):
                    return "不在允许的教师名单内"
            elif rule_type == "teacher_avoid":
                names = {str(item) for item in params.get("names") or [] if str(item).strip()}
                if any(name and name in info["teacherName"] for name in names):
                    return "在排除的教师名单内"
            elif rule_type == "location_avoid":
                keywords = [str(item) for item in params.get("keywords") or [] if str(item).strip()]
                if any(keyword in info["location"] for keyword in keywords):
                    return "命中排除的上课地点"
            elif rule_type == "property_avoid":
                values = {str(item) for item in params.get("values") or [] if str(item).strip()}
                if info["property"] and info["property"] in values:
                    return "命中排除的课程性质"
        return ""

    def solve(self):
        if getattr(self, "infeasible_reason", ""):
            return self._result()
        picks = []
        self._dfs(0, self.occupied_floor, 0.0, picks)
        return self._result()

    def _dfs(self, index, occupied, credits, picks):
        if len(self.solutions) >= self.max_solutions:
            self.truncated = True
            return
        if time.perf_counter() > self.deadline:
            self.truncated = True
            return
        if index >= len(self.courses):
            self.solutions.append(self._record(picks))
            return
        course = self.courses[index]
        for cls in course["classes"]:
            self.nodes += 1
            if self.check_conflicts and occupied & cls["mask"]:
                continue
            next_credits = credits + course["credits"]
            if self.credit_cap is not None and next_credits > self.credit_cap + 1e-9:
                continue
            next_occupied = occupied | cls["mask"]
            if not self._suffix_ok(index + 1, next_occupied, next_credits):
                continue
            picks.append((course, cls))
            self._dfs(index + 1, next_occupied, next_credits, picks)
            picks.pop()
            if self.truncated:
                return
        if not course["optional"]:
            return
        self._dfs(index + 1, occupied, credits, picks)

    def _suffix_ok(self, start, occupied, credits) -> bool:
        """前向检查：剩余课程是否还有可放的班，学分下界是否超限。"""
        remaining_required = 0.0
        for index in range(start, len(self.courses)):
            course = self.courses[index]
            if course["required"]:
                remaining_required += course["credits"]
            if not self.check_conflicts:
                continue
            has_room = False
            for cls in course["classes"]:
                if not occupied & cls["mask"]:
                    has_room = True
                    break
            if not has_room and course["required"]:
                return False
        if self.credit_cap is not None and credits + remaining_required > self.credit_cap + 1e-9:
            return False
        return True

    # ---------- 指标与打分 ----------

    def _record(self, picks):
        day_cells = [set() for _ in range(MAX_DAY + 1)]
        early = late = 0
        credits = 0.0
        margins = []
        teachers = []
        current_hits = 0
        for course, cls in picks:
            credits += course["credits"]
            if cls["early"]:
                early += 1
            if cls["late"]:
                late += 1
            if cls.get("current"):
                current_hits += 1
            for day, jieci in cls["day_cells"]:
                day_cells[day].add(jieci)
            margins.append(cls["margin_norm"])
            teachers.append(cls["teacherName"])
        used_days = [day for day in range(1, MAX_DAY + 1) if day_cells[day]]
        gaps = sum(
            max(day_cells[day]) - min(day_cells[day]) + 1 - len(day_cells[day])
            for day in used_days
        )
        day_counts = [0] * (MAX_DAY + 1)
        properties = []
        locations = []
        for _, cls in picks:
            for day in {day for day, _jieci in cls["day_cells"]}:
                day_counts[day] += 1
            properties.append(cls.get("property") or "")
            locations.append(cls.get("location") or "")
        metrics = {
            "credits": round(credits, 2),
            "courseCount": len(picks),
            "earlyCount": early,
            "lateCount": late,
            "freeDays": MAX_DAY - len(used_days),
            "gaps": gaps,
            "usedDays": len(used_days),
            "marginNorm": round(sum(margins) / len(margins), 4) if margins else 0.0,
            "teachers": teachers,
            "currentHits": current_hits,
            "dayCounts": day_counts[1:],
            "properties": properties,
            "locations": locations,
        }
        return {
            "picks": list(picks),
            "metrics": metrics,
            "score": self._score(metrics),
            # 方案族只看「课表形状」（每门课的时段），老师/教室/班级号作为族内变体。
            "signature": tuple(
                (course["key"], tuple(sorted(tuple(slot) for slot in cls["slots"])))
                for course, cls in picks
            ),
        }

    def _score(self, metrics):
        tiers = {}
        for rule in self.soft_rules:
            value = self._rule_value(rule, metrics)
            if value is None:
                continue
            weight = max(0.0, _to_float(rule.get("weight"), 1.0))
            if weight <= 0:
                continue
            try:
                tier = int(rule.get("tier") or 1)
            except Exception:
                tier = 1
            bucket = tiers.setdefault(tier, [0.0, 0.0])
            bucket[0] += value * weight
            bucket[1] += weight
        return tuple(
            round(tiers[tier][0] / tiers[tier][1], 6) for tier in sorted(tiers)
        )

    def _rule_value(self, rule, metrics):
        rule_id = rule.get("type") or rule.get("id")
        params = rule.get("params") or {}
        count = max(1, metrics["courseCount"])
        if rule_id == "no_early":
            periods = {int(item) for item in params.get("periods") or [1, 2]}
            return 1.0 - metrics["earlyCount"] / count
        if rule_id == "no_late":
            return 1.0 - metrics["lateCount"] / count
        if rule_id == "free_days":
            days = params.get("days") or []
            if not days:
                return metrics["freeDays"] / MAX_DAY
            return metrics["freeDays"] / max(1, len(days))
        if rule_id == "avoid_days":
            days = [int(day) for day in params.get("days") or [] if 1 <= int(day) <= MAX_DAY]
            if not days:
                return None
            counts = metrics["dayCounts"]
            load = sum(counts[day - 1] for day in days) / (count * len(days))
            return max(0.0, 1.0 - load)
        if rule_id == "fewer_courses":
            total = max(1, len(getattr(self, "courses", [])))
            return 1.0 - metrics["courseCount"] / total
        if rule_id == "credits":
            if self.total_credits <= 0:
                return 0.0
            target = params.get("target")
            if target not in (None, ""):
                return max(0.0, 1.0 - abs(metrics["credits"] - _to_float(target)) / max(1.0, self.total_credits))
            return metrics["credits"] / self.total_credits
        if rule_id == "compact":
            return 1.0 / (1.0 + metrics["gaps"] / 4.0)
        if rule_id == "capacity":
            return metrics["marginNorm"]
        if rule_id == "keep_current":
            if not getattr(self, "current_available", 0):
                return None
            return metrics["currentHits"] / self.current_available
        if rule_id == "teacher_preference":
            prefer = {str(item) for item in params.get("prefer") or []}
            avoid = {str(item) for item in params.get("avoid") or []}
            if not prefer and not avoid:
                return None
            hits = sum(1 for name in metrics["teachers"] if name in prefer)
            misses = sum(1 for name in metrics["teachers"] if name in avoid)
            return max(0.0, min(1.0, 0.5 + (hits - misses) / (2 * count)))
        return None

    # ---------- 结果 ----------

    def _rank_key(self, solution):
        return (
            tuple(-value for value in solution["score"]),
            -solution["metrics"]["credits"],
            -solution["metrics"]["courseCount"],
            solution["signature"],
        )

    def _variant_key(self, solution):
        """族内代表：优先保留当前班，其次余量大，最后按班级号稳定排序。"""
        classes = tuple(
            (
                cls["classNo"],
                cls["jxbId"],
                -1 if cls.get("current") else 0,
                -cls["margin_norm"],
            )
            for _, cls in solution["picks"]
        )
        return (
            tuple(-value for value in solution["score"]),
            -solution["metrics"].get("currentHits", 0),
            -solution["metrics"]["marginNorm"],
            classes,
        )

    def families(self, limit=30):
        buckets = {}
        for solution in self.solutions:
            signature = solution["signature"]
            entry = buckets.get(signature)
            if entry is None:
                buckets[signature] = {"solution": solution, "count": 1}
                continue
            entry["count"] += 1
            if self._variant_key(solution) < self._variant_key(entry["solution"]):
                entry["solution"] = solution
        items = sorted(buckets.values(), key=lambda entry: self._rank_key(entry["solution"]))
        return items[:limit], len(buckets)

    def diversify(self, families, limit, min_diff_ratio=0.25):
        """让前几个方案真正「不同」：与已选方案至少差若干门课的时段。"""
        if not families:
            return []
        course_count = max(1, len(families[0]["solution"]["picks"]))
        threshold = max(1, int(round(course_count * min_diff_ratio)))
        selected = []
        accepted = []

        def distance(sig_a, sig_b):
            other = dict(sig_b)
            return sum(1 for key, slots in sig_a if other.get(key) != slots)

        for entry in families:
            signature = entry["solution"]["signature"]
            if all(distance(signature, other) >= threshold for other in accepted):
                selected.append(entry)
                accepted.append(signature)
                if len(selected) >= limit:
                    return selected
        if len(selected) < limit:
            for entry in families:
                if all(entry is not item for item in selected):
                    selected.append(entry)
                    if len(selected) >= limit:
                        break
        return selected

    def _result(self):
        families, total_families = self.families()
        return {
            "families": families,
            "totalFamilies": total_families,
            "totalSolutions": len(self.solutions),
            "truncated": self.truncated,
            "nodes": self.nodes,
            "courses": self.courses,
            "excluded": self.excluded,
            "infeasibleReason": getattr(self, "infeasible_reason", ""),
            "totalCredits": self.total_credits,
            "avoidMask": self.avoid_mask,
            "occupiedFloor": self.occupied_floor,
        }

    # ---------- 解释 ----------

    def plan_items(self, solution):
        """把方案转成「每门课选哪个班 + 备选班」，备选班保证不与方案冲突。"""
        chosen_map = {course["key"]: cls for course, cls in solution["picks"]}
        all_mask = self.occupied_floor
        for cls in chosen_map.values():
            all_mask |= cls["mask"]
        items = []
        for course, cls in solution["picks"]:
            other_mask = all_mask & ~cls["mask"]
            alternates = []
            for candidate in course["classes"]:
                if candidate["classNo"] == cls["classNo"]:
                    continue
                if candidate["mask"] & other_mask:
                    continue
                alternates.append(candidate)
            alternates.sort(key=lambda item: item["margin_norm"], reverse=True)
            items.append(
                {
                    "courseKey": course["key"],
                    "categoryId": course["categoryId"],
                    "kchId": course["kchId"],
                    "courseName": course["courseName"],
                    "credits": course["credits"],
                    "required": course["required"],
                    "chosen": cls,
                    "alternates": alternates,
                }
            )
        skipped = [
            {"courseKey": course["key"], "courseName": course["courseName"], "credits": course["credits"]}
            for course in self.courses
            if course["key"] not in chosen_map
        ]
        return items, skipped

    def explain(self, solution):
        """为方案中的每门课说明：为什么是这个班，其他班被哪条规则排除。"""
        items, _ = self.plan_items(solution)
        chosen_map = {item["courseKey"]: item["chosen"] for item in items}
        all_mask = self.occupied_floor
        for cls in chosen_map.values():
            all_mask |= cls["mask"]
        reasons = {}
        for course in self.courses:
            chosen = chosen_map.get(course["key"])
            other_mask = (all_mask & ~chosen["mask"]) if chosen else all_mask
            rows = []
            for cls in course["classes"]:
                if chosen and cls["classNo"] == chosen["classNo"]:
                    rows.append({"classNo": cls["classNo"], "reason": "已选入方案", "selected": True})
                    continue
                if cls["mask"] & self.occupied_floor:
                    rows.append(
                        {
                            "classNo": cls["classNo"],
                            "reason": f"与当前课表冲突：{_format_mask_cells(cls['mask'] & self.occupied_floor)}",
                        }
                    )
                    continue
                if cls["mask"] & other_mask:
                    clash = next(
                        (
                            item["courseName"]
                            for item in items
                            if item["courseKey"] != course["key"]
                            and item["chosen"]["mask"] & cls["mask"]
                        ),
                        "",
                    )
                    rows.append(
                        {
                            "classNo": cls["classNo"],
                            "reason": f"与方案内《{clash or '其他课程'}》冲突",
                        }
                    )
                    continue
                rows.append({"classNo": cls["classNo"], "reason": "未被选中（其他班级更优）"})
            for row in course["excluded"]:
                rows.append(row)
            reasons[course["key"]] = rows
        return reasons


class ScheduleMixin:
    SCHEDULE_MAX_CANDIDATES = 30
    SCHEDULE_MAX_PLANS = 20
    SCHEDULE_STALE_SECONDS = 600

    # ---------- 状态 ----------

    def _ensure_schedule_state(self):
        if not hasattr(self, "schedule_candidates"):
            self.schedule_candidates = {}
            self.schedule_rules = copy.deepcopy(DEFAULT_RULES)
            self.schedule_plans = {}
            self.schedule_next_plan_id = 1
            self.schedule_latest_plan_id = None

    def _public_candidate(self, candidate: dict):
        classes = candidate.get("classes") or []
        loaded_at = candidate.get("classesLoadedAt")
        return {
            "key": candidate["key"],
            "categoryId": candidate["categoryId"],
            "kchId": candidate["kchId"],
            "courseName": candidate.get("courseName") or candidate["kchId"],
            "credits": candidate.get("credits") or 0.0,
            "required": bool(candidate.get("required", True)),
            "pinnedClassNos": list(candidate.get("pinnedClassNos") or []),
            "source": candidate.get("source") or "manual",
            "currentClassNo": candidate.get("currentClassNo") or "",
            "currentJxbIds": list(candidate.get("currentJxbIds") or []),
            "classesLoaded": bool(classes),
            "classesLoadedAt": loaded_at,
            "stale": bool(loaded_at) and (time.time() - loaded_at) > self.SCHEDULE_STALE_SECONDS,
            "classCount": len(classes),
            "classes": [
                {
                    "classNo": cls.get("classNo"),
                    "teacherName": cls.get("teacherName") or "",
                    "sksj": cls.get("sksj") or "",
                    "location": cls.get("location") or "",
                    "capacity": cls.get("capacity"),
                    "selectedCount": cls.get("selectedCount"),
                    "slots": cls.get("slots") or [],
                }
                for cls in classes
            ],
        }

    def schedule_state(self):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            timetable = self.fetch_timetable(refresh=False)
            candidates = [
                self._public_candidate(candidate)
                for candidate in self.schedule_candidates.values()
            ]
            max_credit = timetable.get("maxCredit") or 0.0
            current_credit = timetable.get("currentCredit") or 0.0
            cap = None
            for rule in rule_list(self.schedule_rules):
                if rule.get("type") == "credit_cap" and rule.get("enabled", True):
                    value = (rule.get("params") or {}).get("max")
                    if value not in (None, ""):
                        cap = _to_float(value)
            latest = self.schedule_plans.get(self.schedule_latest_plan_id or "")
            return {
                "candidates": candidates,
                "rules": copy.deepcopy(self.schedule_rules),
                "catalogs": {
                    "rules": copy.deepcopy(RULE_CATALOG),
                    "weekdays": [
                        {"value": day, "label": label}
                        for day, label in sorted(WEEKDAY_LABELS.items())
                    ],
                    "periods": MAX_JIECI,
                    "weeks": [
                        {"value": "all", "label": "全部周"},
                        {"value": "odd", "label": "单周"},
                        {"value": "even", "label": "双周"},
                        {"value": "1-8", "label": "1-8 周"},
                        {"value": "9-16", "label": "9-16 周"},
                    ],
                },
                "credit": {
                    "max": max_credit,
                    "current": current_credit,
                    "remaining": round(max(0.0, max_credit - current_credit), 2),
                    "cap": cap,
                },
                "limits": {
                    "maxCandidates": self.SCHEDULE_MAX_CANDIDATES,
                    "maxPlans": self.SCHEDULE_MAX_PLANS,
                },
                "latestPlan": {
                    "planId": latest["planId"],
                    "totalSolutions": latest["totalSolutions"],
                    "totalFamilies": latest["totalFamilies"],
                    "truncated": latest["truncated"],
                    "solveMs": latest["solveMs"],
                }
                if latest
                else None,
            }

    # ---------- 候选池 ----------

    def _resolve_category_for_course(self, kch_id: str):
        for category_id, course_id in (self.class_cache or {}).keys():
            if str(course_id) == str(kch_id):
                return category_id
        for category_id, bucket in (self.course_info_cache or {}).items():
            if str(kch_id) in {str(key) for key in bucket}:
                return category_id
        for candidate in getattr(self, "schedule_candidates", {}).values():
            if str(candidate["kchId"]) == str(kch_id):
                return candidate["categoryId"]
        return None

    def _schedule_category_index(self, force: bool = False):
        """建立 kchId -> (categoryId, courseName, credits) 索引，用于「导入当前课表」时回填大类。"""
        cached = getattr(self, "_schedule_category_index_cache", None)
        if cached and not force and time.time() - cached["builtAt"] < 900:
            return cached["index"]
        index = {}
        categories = list(self.big_list_cache or [])
        self._log_info(f"构建课程大类索引: {len(categories)} 个大类")
        for category_id, target in enumerate(categories):
            page = 1
            while page <= 6:
                filters = {"majorIds": [target[4]]} if len(target) > 4 and target[4] else {}
                result = self.mod.fetch_small_list(
                    target, self._log_renderable, self._log_debug, page, remote_filters=filters
                )
                bucket = result.get("courses") or {}
                if not bucket:
                    break
                for kch_id, class_list in bucket.items():
                    first = class_list[0] if class_list else {}
                    index.setdefault(
                        str(kch_id),
                        {
                            "categoryId": category_id,
                            "courseName": first.get("kcmc") or "",
                            "credits": self._to_float_or_none(
                                self.mod.get_course_credit_text(class_list)
                            )
                            or 0.0,
                        },
                    )
                if not result.get("has_more"):
                    break
                page += 1
        self._schedule_category_index_cache = {"index": index, "builtAt": time.time()}
        return index

    def _schedule_items_from_timetable(self):
        timetable = self.fetch_timetable(refresh=False)
        entries = list(timetable.get("entries") or [])
        index = None
        items = []
        unresolved = []
        for entry in entries:
            kch_id = str(entry.get("kchId") or "")
            if not kch_id:
                continue
            category_id = entry.get("categoryId")
            course_name = entry.get("name") or ""
            credits = entry.get("creditValue") or 0.0
            if category_id in (None, ""):
                category_id = self._resolve_category_for_course(kch_id)
            if category_id in (None, ""):
                if index is None:
                    index = self._schedule_category_index()
                category_id = (index.get(kch_id) or {}).get("categoryId")
            if category_id in (None, ""):
                unresolved.append(
                    {
                        "kchId": kch_id,
                        "courseName": course_name,
                        "reason": "无法确定所属大类，请在课程树里展开该课后手动加入",
                    }
                )
                continue
            if index is not None and kch_id in index:
                course_name = course_name or index[kch_id]["courseName"]
                credits = credits or index[kch_id]["credits"]
            items.append(
                {
                    "categoryId": int(category_id),
                    "kchId": kch_id,
                    "currentClassNo": entry.get("classNo"),
                    "currentJxbIds": [
                        str(value)
                        for value in (entry.get("jxbId"), entry.get("doJxbId"))
                        if value
                    ],
                    "courseName": course_name,
                    "credits": credits,
                    "source": "timetable",
                }
            )
        return items, unresolved

    def _schedule_items_from_selection(self, selection: dict):
        items = []
        includes = (selection or {}).get("includes") or []
        for entry in includes:
            category_id = entry.get("categoryId")
            kch_id = entry.get("kchId")
            if category_id in (None, "") or not kch_id:
                continue
            items.append(
                {
                    "categoryId": int(category_id),
                    "kchId": str(kch_id),
                    "classNo": entry.get("classNo") if entry.get("type") == "class" else None,
                    "source": "tree",
                }
            )
        return items

    def add_schedule_candidates(self, payload: dict):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            items = list(payload.get("items") or [])
            unresolved = []
            if payload.get("fromTimetable"):
                timetable_items, unresolved = self._schedule_items_from_timetable()
                items.extend(timetable_items)
            if payload.get("selection"):
                items.extend(self._schedule_items_from_selection(payload["selection"]))
            if not items:
                raise ValueError("没有可加入的课程")
            added = 0
            updated = 0
            skipped = []
            for item in items:
                try:
                    category_id = int(item.get("categoryId"))
                except Exception:
                    skipped.append({"item": item, "reason": "缺少大类"})
                    continue
                kch_id = str(item.get("kchId") or "").strip()
                if not kch_id:
                    skipped.append({"item": item, "reason": "缺少课程号"})
                    continue
                key = f"{category_id}:{kch_id}"
                candidate = self.schedule_candidates.get(key)
                if candidate is None:
                    if len(self.schedule_candidates) >= self.SCHEDULE_MAX_CANDIDATES:
                        raise ValueError(
                            f"排课候选最多 {self.SCHEDULE_MAX_CANDIDATES} 门，请先移除部分课程"
                        )
                    candidate = {
                        "key": key,
                        "categoryId": category_id,
                        "kchId": kch_id,
                        "courseName": item.get("courseName") or "",
                        "credits": _to_float(item.get("credits")),
                        "required": True,
                        "pinnedClassNos": [],
                        "classes": [],
                        "classesLoadedAt": None,
                        "currentClassNo": "",
                        "currentJxbIds": [],
                        "source": item.get("source") or "manual",
                    }
                    self.schedule_candidates[key] = candidate
                    added += 1
                else:
                    updated += 1
                    if not candidate.get("courseName") and item.get("courseName"):
                        candidate["courseName"] = item["courseName"]
                    if not candidate.get("credits") and item.get("credits"):
                        candidate["credits"] = _to_float(item.get("credits"))
                class_no = item.get("classNo")
                if class_no not in (None, "") and str(class_no) not in candidate["pinnedClassNos"]:
                    candidate["pinnedClassNos"].append(str(class_no))
                current_class_no = item.get("currentClassNo")
                if current_class_no not in (None, ""):
                    candidate["currentClassNo"] = str(current_class_no)
                for value in item.get("currentJxbIds") or []:
                    if value and str(value) not in candidate["currentJxbIds"]:
                        candidate["currentJxbIds"].append(str(value))
            self._log_info(
                f"排课候选: 新增 {added} 门，已有 {updated} 门，当前 {len(self.schedule_candidates)} 门"
            )
            return {
                "added": added,
                "updated": updated,
                "skipped": skipped,
                "unresolved": unresolved,
                "state": self.schedule_state(),
            }

    def remove_schedule_candidates(self, payload: dict):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            keys = payload.get("keys") or []
            if payload.get("key"):
                keys = list(keys) + [payload["key"]]
            removed = []
            for key in keys:
                if key in self.schedule_candidates:
                    self.schedule_candidates.pop(key, None)
                    removed.append(key)
            return {"removed": removed, "state": self.schedule_state()}

    def clear_schedule_candidates(self):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            self.schedule_candidates = {}
            self.schedule_plans = {}
            self.schedule_latest_plan_id = None
            return {"ok": True, "state": self.schedule_state()}

    def update_schedule_candidate(self, payload: dict):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            key = payload.get("key")
            candidate = self.schedule_candidates.get(key)
            if candidate is None:
                raise ValueError("候选课程不存在")
            if "required" in payload:
                candidate["required"] = bool(payload["required"])
            if "pinnedClassNos" in payload:
                candidate["pinnedClassNos"] = [
                    str(item) for item in (payload.get("pinnedClassNos") or []) if item not in (None, "")
                ]
            if "credits" in payload:
                candidate["credits"] = _to_float(payload["credits"])
            return {"ok": True, "state": self.schedule_state()}

    def load_schedule_classes(self, payload: dict | None = None):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            payload = payload or {}
            refresh = bool(payload.get("refresh"))
            limit = max(1, int(payload.get("limit") or 30))
            pending = [
                candidate
                for candidate in self.schedule_candidates.values()
                if refresh or not candidate.get("classes")
            ]
            loaded = 0
            failed = []
            for candidate in pending[:limit]:
                try:
                    data = self.fetch_classes(
                        candidate["categoryId"], candidate["kchId"], refresh=refresh
                    )
                except Exception as exc:
                    failed.append({"key": candidate["key"], "error": str(exc)})
                    continue
                candidate["classes"] = data.get("classes") or []
                candidate["classesLoadedAt"] = time.time()
                if data.get("courseName") and not candidate.get("courseName"):
                    candidate["courseName"] = data["courseName"]
                if data.get("creditValue") and not candidate.get("credits"):
                    candidate["credits"] = _to_float(data["creditValue"])
                loaded += 1
            remaining = len(pending) - loaded - len(failed)
            self._log_info(
                f"排课教学班: 加载 {loaded} 门"
                + (f"，失败 {len(failed)} 门" if failed else "")
                + (f"，剩余 {remaining} 门" if remaining > 0 else "")
            )
            return {
                "loaded": loaded,
                "failed": failed,
                "pending": max(0, remaining),
                "state": self.schedule_state(),
            }

    # ---------- 规则 ----------

    def _migrate_legacy_rules(self, payload: dict):
        """旧格式（hardRules/softRules/creditCap/includeSelected）迁移成统一列表。"""
        incoming = [make_rule("no_conflict"), make_rule("one_class_per_course")]
        incoming.append(
            make_rule(
                "include_selected",
                enabled=bool(payload.get("includeSelected", True)),
            )
        )
        if "creditCap" in payload:
            cap = payload.get("creditCap")
            incoming.append(
                make_rule(
                    "credit_cap",
                    enabled=cap not in (None, ""),
                    params={"max": cap},
                )
            )
        else:
            incoming.append(make_rule("credit_cap"))
        hard_in = payload.get("hardRules")
        if hard_in is None:
            hard_in = [
                {"type": "avoid_slots", "params": entry}
                for entry in (payload.get("avoidSlots") or [])
            ]
        incoming.extend(dict(rule) for rule in hard_in or [] if isinstance(rule, dict))
        soft_in = payload.get("softRules")
        if soft_in is None:
            soft_in = [rule for rule in DEFAULT_RULES["rules"] if rule_kind(rule["type"]) == "soft"]
        incoming.extend(dict(rule) for rule in soft_in or [] if isinstance(rule, dict))
        return incoming

    def _normalize_schedule_rules(self, rules: dict):
        payload = rules if isinstance(rules, dict) else {}
        incoming = payload.get("rules")
        if not isinstance(incoming, list):
            incoming = self._migrate_legacy_rules(payload)

        def text_list(value):
            parts = value.replace("，", ",").split(",") if isinstance(value, str) else list(value or [])
            out = []
            for item in parts:
                text = str(item).strip()
                if text and text not in out:
                    out.append(text)
            return out

        def day_list(value):
            out = []
            for item in value or []:
                try:
                    day = int(item)
                except Exception:
                    continue
                if 1 <= day <= MAX_DAY and day not in out:
                    out.append(day)
            return sorted(out)

        def period_list(value):
            out = []
            for item in value or []:
                try:
                    period = int(item)
                except Exception:
                    continue
                if 1 <= period <= MAX_JIECI and period not in out:
                    out.append(period)
            return sorted(out)

        def normalize_params(rule_type, params_in):
            spec = RULE_TYPES.get(rule_type) or {}
            params = copy.deepcopy(spec.get("defaults") or {})
            params.update(params_in if isinstance(params_in, dict) else {})
            for key, value in list(params.items()):
                if key == "days":
                    params[key] = day_list(value)
                elif key == "periods":
                    params[key] = period_list(value)
                elif key == "weeks":
                    params[key] = str(value or "all")
                elif key in ("names", "keywords", "values", "prefer", "avoid"):
                    params[key] = text_list(value)
                elif key in ("target", "max"):
                    params[key] = None if value in (None, "") else round(_to_float(value), 2)
            return params

        normalized = []
        seen_builtin = set()
        used_ids = set()
        for index, raw in enumerate(incoming):
            if not isinstance(raw, dict):
                continue
            rule_type = str(raw.get("type") or "").strip()
            spec = RULE_TYPES.get(rule_type)
            if spec is None:
                continue
            if spec.get("builtin"):
                if rule_type in seen_builtin:
                    continue
                seen_builtin.add(rule_type)
            default_id = f"{'rule' if spec.get('builtin') else spec['kind']}-{rule_type}"
            rule_id = str(raw.get("id") or (default_id if spec.get("builtin") else f"{default_id}-{index}"))
            while rule_id in used_ids:
                rule_id = f"{rule_id}-x"
            used_ids.add(rule_id)
            rule = {
                "id": rule_id,
                "type": rule_type,
                "enabled": bool(raw.get("enabled", True)),
                "params": normalize_params(rule_type, raw.get("params")),
            }
            if spec["kind"] == "soft":
                try:
                    tier = int(raw.get("tier", spec.get("tier", 2)))
                except Exception:
                    tier = int(spec.get("tier", 2))
                rule["tier"] = max(1, tier)
                rule["weight"] = max(
                    0.0, _to_float(raw.get("weight"), spec.get("weight", 0.5))
                )
            normalized.append(rule)

        missing_builtin = [
            spec["type"]
            for spec in RULE_CATALOG
            if spec.get("builtin") and spec["type"] not in seen_builtin
        ]
        for rule_type in reversed(missing_builtin):
            normalized.insert(0, make_rule(rule_type))

        builtin_order = {
            spec["type"]: i for i, spec in enumerate(RULE_CATALOG) if spec.get("builtin")
        }
        hard = [rule for rule in normalized if rule_kind(rule["type"]) == "hard"]
        soft = [rule for rule in normalized if rule_kind(rule["type"]) == "soft"]
        hard.sort(
            key=lambda rule: (0, builtin_order[rule["type"]])
            if rule["type"] in builtin_order
            else (1, 0)
        )
        catalog_order = {spec["type"]: i for i, spec in enumerate(RULE_CATALOG)}
        soft.sort(
            key=lambda rule: (
                rule.get("tier", 2),
                catalog_order.get(rule["type"], 999),
                rule["id"],
            )
        )
        return {"rules": hard + soft}

    def update_schedule_rules(self, payload: dict):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            self.schedule_rules = self._normalize_schedule_rules(payload.get("rules") or payload)
            return {"ok": True, "rules": copy.deepcopy(self.schedule_rules)}

    # ---------- 求解 ----------

    def _schedule_occupied(self, timetable: dict) -> int:
        candidate_ids = {str(item["kchId"]) for item in self.schedule_candidates.values()}
        mask = 0
        for entry in (timetable or {}).get("entries") or []:
            if str(entry.get("kchId") or "") in candidate_ids:
                continue
            mask |= schedule_cell_mask(entry.get("slots") or [])
        return mask

    def _solver_courses(self):
        courses = []
        for candidate in self.schedule_candidates.values():
            if not candidate.get("classes"):
                continue
            courses.append(
                {
                    "key": candidate["key"],
                    "categoryId": candidate["categoryId"],
                    "kchId": candidate["kchId"],
                    "courseName": candidate.get("courseName") or candidate["kchId"],
                    "credits": _to_float(candidate.get("credits")),
                    "required": bool(candidate.get("required", True)),
                    "currentClassNo": candidate.get("currentClassNo") or "",
                    "currentJxbIds": candidate.get("currentJxbIds") or [],
                    "pinnedClassNos": candidate.get("pinnedClassNos") or [],
                    "classes": candidate["classes"],
                }
            )
        return courses

    def _public_plan_item(self, item: dict):
        chosen = item["chosen"]
        return {
            "courseKey": item["courseKey"],
            "categoryId": item["categoryId"],
            "kchId": item["kchId"],
            "courseName": item["courseName"],
            "credits": item["credits"],
            "required": item["required"],
            "classNo": chosen["classNo"],
            "classLabel": _class_label(chosen["classNo"], chosen["jxbId"]),
            "isCurrent": bool(chosen.get("current")),
            "teacherName": chosen["teacherName"],
            "location": chosen["location"],
            "sksj": chosen["sksj"],
            "slots": chosen["slots"],
            "capacity": chosen["capacity"],
            "selectedCount": chosen["selectedCount"],
            "margin": chosen["margin"],
            "alternateCount": len(item["alternates"]),
            "alternates": [
                {
                    "classNo": alt["classNo"],
                    "classLabel": _class_label(alt["classNo"], alt["jxbId"]),
                    "teacherName": alt["teacherName"],
                    "sksj": alt["sksj"],
                }
                for alt in item["alternates"]
            ],
        }

    def solve_schedule(self, payload: dict | None = None):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            payload = payload or {}
            candidates = list(self.schedule_candidates.values())
            if not candidates:
                raise ValueError("请先添加排课候选课程")
            missing = [
                candidate["key"] for candidate in candidates if not candidate.get("classes")
            ]
            if missing:
                raise ValueError(f"还有 {len(missing)} 门课程未加载教学班，请先拉取教学班")
            if payload.get("rules"):
                self.schedule_rules = self._normalize_schedule_rules(payload["rules"])
            rules = copy.deepcopy(self.schedule_rules)
            timetable = self.fetch_timetable(refresh=bool(payload.get("refreshTimetable")))
            occupied = (
                self._schedule_occupied(timetable)
                if rules_rule_enabled(rules, "include_selected")
                else 0
            )
            started = time.perf_counter()
            solver = ScheduleSolver(
                self._solver_courses(),
                rules,
                occupied_mask=occupied,
                max_solutions=int(payload.get("maxSolutions") or 8000),
                time_budget_ms=int(payload.get("timeBudgetMs") or 700),
            )
            result = solver.solve()
            solve_ms = int((time.perf_counter() - started) * 1000)
            max_plans = max(1, int(payload.get("maxPlans") or self.SCHEDULE_MAX_PLANS))
            ranked, total_families = solver.families(limit=max(200, max_plans * 20))
            families = (
                solver.diversify(ranked, max_plans)
                if payload.get("diversify", True)
                else ranked[:max_plans]
            )
            base_signature = families[0]["solution"]["signature"] if families else ()
            base_slots = dict(base_signature)
            plan_id = f"plan-{self.schedule_next_plan_id}"
            self.schedule_next_plan_id += 1
            plans = []
            for index, entry in enumerate(families):
                solution = entry["solution"]
                items, skipped = solver.plan_items(solution)
                metrics = solution["metrics"]
                diff_count = sum(
                    1 for key, slots in solution["signature"] if base_slots.get(key) != slots
                )
                warnings = []
                if not solver.check_conflicts:
                    warnings.append("「不与已排课程冲突」已关闭，方案里可能存在时间重叠")
                if not solver.enforce_one_class:
                    warnings.append("「每门课恰好一个教学班」已关闭，部分课程可能被放弃")
                if not rules_rule_enabled(rules, "include_selected"):
                    warnings.append("没有把当前课表当作占用，方案与已选课程不保证共存")
                zero_margin = [item for item in items if item["chosen"]["margin"] is not None and item["chosen"]["margin"] <= 0]
                if zero_margin:
                    warnings.append(
                        "、".join(
                            f"{item['courseName']}({_class_label(item['chosen']['classNo'], item['chosen']['jxbId'])})"
                            for item in zero_margin[:4]
                        )
                        + " 余量为 0，抢到的概率较低"
                    )
                stale = [
                    candidate["courseName"] or candidate["kchId"]
                    for candidate in candidates
                    if candidate.get("classesLoadedAt")
                    and time.time() - candidate["classesLoadedAt"] > self.SCHEDULE_STALE_SECONDS
                ]
                if stale:
                    warnings.append("教学班数据超过 10 分钟，容量可能已变化：" + "、".join(stale[:4]))
                plans.append(
                    {
                        "index": index,
                        "score": list(solution["score"]),
                        "metrics": metrics,
                        "variantCount": entry["count"],
                        "diffFromBest": diff_count,
                        "credits": metrics["credits"],
                        "courseCount": metrics["courseCount"],
                        "items": [self._public_plan_item(item) for item in items],
                        "skipped": skipped,
                        "warnings": warnings,
                        "explanations": solver.explain(solution)
                        if index < 3
                        else {},
                    }
                )
            analysis = {}
            if total_families == 0:
                analysis = self._schedule_infeasible_analysis(solver, rules, occupied)
            plan = {
                "planId": plan_id,
                "createdAt": time.time(),
                "rules": rules,
                "solveMs": solve_ms,
                "nodes": result["nodes"],
                "totalSolutions": result["totalSolutions"],
                "totalFamilies": total_families,
                "truncated": result["truncated"],
                "infeasibleReason": result["infeasibleReason"],
                "plans": plans,
                "analysis": analysis,
                "solver": solver,
                "families": families,
            }
            self.schedule_plans[plan_id] = plan
            self.schedule_latest_plan_id = plan_id
            for stale_id in list(self.schedule_plans)[:-3]:
                self.schedule_plans.pop(stale_id, None)
            self._log_info(
                f"排课求解: {len(plans)} 个方案族 / {result['totalSolutions']} 个可行解 · "
                f"{solve_ms}ms · 节点 {result['nodes']}"
                + ("（已截断）" if result["truncated"] else "")
            )
            if total_families == 0:
                self._log_warn("排课求解: 没有可行方案，请放宽规则或减少候选课程")
            return {
                "planId": plan_id,
                "solveMs": solve_ms,
                "nodes": result["nodes"],
                "totalSolutions": result["totalSolutions"],
                "totalFamilies": total_families,
                "truncated": result["truncated"],
                "infeasibleReason": result["infeasibleReason"],
                "plans": plans,
                "analysis": analysis,
                "rules": rules,
            }

    def _schedule_infeasible_analysis(self, solver, rules, occupied):
        """无解时：找出「哪门课导致的」，并检查去掉它是否能解。"""
        blocked = []
        for course in solver.courses:
            usable = [cls for cls in course["classes"] if not cls["mask"] & occupied]
            if not usable:
                detail = "所有教学班都与当前课表冲突"
                if course["excluded"]:
                    detail = "所有教学班都被规则排除：" + "、".join(
                        f"{row['classNo']}({row['reason']})" for row in course["excluded"][:3]
                    )
                blocked.append(
                    {
                        "courseKey": course["key"],
                        "courseName": course["courseName"],
                        "detail": detail,
                    }
                )
        removable = []
        if len(solver.courses) > 1:
            for course in solver.courses:
                if not course["required"]:
                    continue
                subset = [item for item in solver.courses if item["key"] != course["key"]]
                trial = ScheduleSolver(
                    [
                        {
                            "key": item["key"],
                            "categoryId": item["categoryId"],
                            "kchId": item["kchId"],
                            "courseName": item["courseName"],
                            "credits": item["credits"],
                            "required": True,
                            "classes": [
                                {
                                    "classNo": cls["classNo"],
                                    "jxbId": cls["jxbId"],
                                    "doJxbId": cls["doJxbId"],
                                    "teacherName": cls["teacherName"],
                                    "location": cls["location"],
                                    "sksj": cls["sksj"],
                                    "slots": cls["slots"],
                                    "capacity": cls["capacity"],
                                    "selectedCount": cls["selectedCount"],
                                }
                                for cls in item["classes"]
                            ],
                        }
                        for item in subset
                    ],
                    {
                        "rules": [
                            dict(rule, enabled=False)
                            if rule.get("type") == "credit_cap"
                            else rule
                            for rule in rule_list(rules)
                        ]
                    },
                    occupied_mask=occupied,
                    max_solutions=200,
                    time_budget_ms=300,
                )
                if trial.solve()["totalFamilies"]:
                    removable.append(
                        {
                            "courseKey": course["key"],
                            "courseName": course["courseName"],
                            "detail": "去掉这门课后有可行方案",
                        }
                    )
                if len(removable) >= 5:
                    break
        return {"blockedCourses": blocked, "removableCourses": removable}

    # ---------- 执行 ----------

    def _get_plan(self, payload: dict):
        plan_id = payload.get("planId") or self.schedule_latest_plan_id
        plan = self.schedule_plans.get(plan_id or "")
        if plan is None:
            raise ValueError("排课方案不存在或已过期，请重新求解")
        index = int(payload.get("index") or 0)
        families = plan.get("families") or []
        if index < 0 or index >= len(families):
            raise ValueError("方案序号无效")
        return plan, index, families[index]

    def execute_schedule(self, payload: dict | None = None):
        with self.lock:
            self._require_auth()
            self._ensure_schedule_state()
            payload = payload or {}
            mode = str(payload.get("mode") or "select")
            plan, index, family = self._get_plan(payload)
            if mode == "grab":
                return self._schedule_execute_grab(plan, index, family, payload)
            return self._schedule_execute_select(plan, index, family, payload)

    def _schedule_execute_select(self, plan, index, family, payload):
        solver = plan["solver"]
        items, _ = solver.plan_items(family["solution"])
        limit = max(1, int(payload.get("maxCourses") or len(items)))
        order = sorted(
            items,
            key=lambda item: (
                1 if item["required"] else 0,
                len(item["chosen"]["classNo"]) and len(item["alternates"]),
                item["chosen"]["margin"] if item["chosen"]["margin"] is not None else 999,
            ),
        )
        self._log_info(
            f"开始执行排课方案 {plan['planId']}#{index}: {min(limit, len(order))} 门课程"
        )
        results = []
        for item in order[:limit]:
            attempts = [item["chosen"], *item["alternates"]]
            success = None
            last_message = ""
            for cls in attempts:
                res = self.choose_class(
                    {
                        "categoryId": item["categoryId"],
                        "kchId": item["kchId"],
                        "doJxbId": cls.get("doJxbId"),
                        "courseName": item["courseName"],
                    }
                )
                if res.get("ok"):
                    success = cls
                    break
                last_message = str(res.get("message") or "选课失败")
            if success is None:
                results.append(
                    {
                        "courseKey": item["courseKey"],
                        "courseName": item["courseName"],
                        "ok": False,
                        "message": last_message or "所有备选教学班都失败",
                    }
                )
                self._log_warn(
                    f"排课执行失败: {item['courseName']} / {last_message or '所有备选教学班都失败'}"
                )
                continue
            results.append(
                {
                    "courseKey": item["courseKey"],
                    "courseName": item["courseName"],
                    "ok": True,
                    "classNo": success["classNo"],
                    "teacherName": success["teacherName"],
                    "sksj": success["sksj"],
                    "message": "选课成功",
                }
            )
        ok_count = sum(1 for item in results if item["ok"])
        self._log_info(f"排课执行完成: {ok_count}/{len(results)} 门成功")
        return {
            "ok": ok_count == len(results),
            "planId": plan["planId"],
            "index": index,
            "mode": "select",
            "results": results,
            "timetable": self.fetch_timetable(refresh=True),
        }

    def _schedule_execute_grab(self, plan, index, family, payload):
        solver = plan["solver"]
        items, _ = solver.plan_items(family["solution"])
        candidates = []
        class_count = 0
        for item in items:
            class_ids = set()
            for cls in [item["chosen"], *item["alternates"]]:
                for value in (cls.get("jxbId"), cls.get("doJxbId")):
                    if value:
                        class_ids.add(str(value))
            class_ids = sorted(class_ids)
            class_count += len(class_ids)
            candidates.append(
                {
                    "categoryId": item["categoryId"],
                    "kchId": item["kchId"],
                    "courseName": item["courseName"],
                    "classIds": class_ids,
                }
            )
        task_id = f"grab-{self.next_grab_task_id}"
        self.next_grab_task_id += 1
        now = time.time()
        task = {
            "id": task_id,
            "name": payload.get("name") or f"排课方案 {plan['planId']}#{index}",
            "expression": "True",
            "context": {"type": "schedule", "planId": plan["planId"], "index": index},
            "status": "running",
            "progress": "等待首次扫描",
            "tickInterval": float(payload.get("tickInterval") or 3),
            "timeoutSeconds": float(payload.get("timeoutSeconds") or 1800),
            "stopOnFirstSuccess": False,
            "errorPolicy": str(payload.get("errorPolicy") or "retry_once"),
            "startMode": "now",
            "startAt": now,
            "createdAt": now,
            "startedAt": now,
            "lastTickAt": 0,
            "tickCount": 0,
            "successCount": 0,
            "lastError": "",
            "lastResult": "",
            "lastTickDebug": {},
            "events": [],
            "candidateCourses": candidates,
            "candidateCourseCount": len(candidates),
            "candidateClassCount": class_count,
        }
        self.grab_tasks[task_id] = task
        self._log_info(
            f"排课生成抢课任务 {task_id}: {task['candidateCourseCount']}门{task['candidateClassCount']}班候选"
        )
        self._publish_grab_state()
        return {"ok": True, "task": self._public_grab_task(task)}
