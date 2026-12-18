export const catalog = [
  {
    type: "no_conflict",
    label: "上课时间不冲突",
    kind: "hard",
    builtin: true,
    defaults: {},
    params: [],
    hint: "候选课之间按实际周次判断，单双周可共用同一节课",
  },
  {
    type: "one_class_per_course",
    label: "每门课恰好一个教学班",
    kind: "hard",
    builtin: true,
    defaults: {},
    params: [],
    hint: "可选课程允许跳过，关闭后所有课程都可跳过",
  },
  {
    label: "已有课程占用",
    params: [
      {
        key: "statuses",
        kind: "statuses",
        label: "课表状态",
      },
    ],
    defaults: {
      statuses: ["selected"],
    },
    type: "include_selected",
    kind: "hard",
    counterpart: "avoid_selected",
    hint: "所选状态的课表课程会继续占用时间，候选中的课程仍参与重排。",
  },
  {
    label: "已有课程占用",
    params: [
      {
        key: "statuses",
        kind: "statuses",
        label: "课表状态",
      },
    ],
    defaults: {
      statuses: ["selected"],
    },
    type: "avoid_selected",
    kind: "soft",
    counterpart: "include_selected",
    hint: "优先减少与所选状态课表课程的时间冲突，候选中的课程仍参与重排。",
  },
  {
    label: "时间安排",
    params: [
      {
        key: "cells",
        kind: "timeGrid",
        label: "时段",
      },
    ],
    defaults: {
      cells: [],
      weeks: "all",
    },
    type: "avoid_slots",
    kind: "hard",
    counterpart: "prefer_free_slots",
    hint: "排除占用所选时间格的教学班。",
  },
  {
    label: "时间安排",
    params: [
      {
        key: "cells",
        kind: "timeGrid",
        label: "时段",
      },
    ],
    defaults: {
      cells: [],
      weeks: "all",
    },
    type: "prefer_free_slots",
    kind: "soft",
    counterpart: "avoid_slots",
    hint: "优先空出所选时间格，不单独区分早八或晚课。",
  },
  {
    label: "学分要求",
    params: [
      {
        key: "min",
        kind: "number",
        label: "最低学分",
        placeholder: "不限",
      },
      {
        key: "max",
        kind: "number",
        label: "学分上限",
        placeholder: "不限",
      },
      {
        key: "target",
        kind: "number",
        label: "目标学分",
        placeholder: "不限",
      },
    ],
    defaults: {
      min: null,
      max: null,
      target: null,
    },
    type: "credit_cap",
    kind: "hard",
    counterpart: "credits",
    hint: "限制排入的候选课程总学分。填写目标后必须恰好达到。",
  },
  {
    label: "学分要求",
    params: [
      {
        key: "min",
        kind: "number",
        label: "最低学分",
        placeholder: "不限",
      },
      {
        key: "max",
        kind: "number",
        label: "学分上限",
        placeholder: "不限",
      },
      {
        key: "target",
        kind: "number",
        label: "目标学分",
        placeholder: "不限",
      },
    ],
    defaults: {
      min: null,
      max: null,
      target: null,
    },
    type: "credits",
    kind: "soft",
    counterpart: "credit_cap",
    hint: "优先接近目标或指定区间，全部留空时学分越多越好。",
  },
  {
    label: "教师要求",
    params: [
      {
        key: "prefer",
        kind: "textList",
        label: "教师",
        hardLabel: "只选",
        softLabel: "优先",
      },
      {
        key: "avoid",
        kind: "textList",
        label: "教师",
        hardLabel: "排除",
        softLabel: "回避",
      },
    ],
    defaults: {
      prefer: [],
      avoid: [],
    },
    type: "teacher_filter",
    kind: "hard",
    counterpart: "teacher_preference",
    hint: "只选名单中的任意一项均可，排除名单优先。",
  },
  {
    label: "教师要求",
    params: [
      {
        key: "prefer",
        kind: "textList",
        label: "教师",
        hardLabel: "只选",
        softLabel: "优先",
      },
      {
        key: "avoid",
        kind: "textList",
        label: "教师",
        hardLabel: "排除",
        softLabel: "回避",
      },
    ],
    defaults: {
      prefer: [],
      avoid: [],
    },
    type: "teacher_preference",
    kind: "soft",
    counterpart: "teacher_filter",
    hint: "优先匹配指定内容的课程，尽量减少回避名单中的课程。",
  },
  {
    label: "上课地点",
    params: [
      {
        key: "prefer",
        kind: "textList",
        label: "地点关键词",
        hardLabel: "只选",
        softLabel: "优先",
      },
      {
        key: "avoid",
        kind: "textList",
        label: "地点关键词",
        hardLabel: "排除",
        softLabel: "回避",
      },
    ],
    defaults: {
      prefer: [],
      avoid: [],
    },
    type: "location_filter",
    kind: "hard",
    counterpart: "location_preference",
    hint: "只选名单中的任意一项均可，排除名单优先。",
  },
  {
    label: "上课地点",
    params: [
      {
        key: "prefer",
        kind: "textList",
        label: "地点关键词",
        hardLabel: "只选",
        softLabel: "优先",
      },
      {
        key: "avoid",
        kind: "textList",
        label: "地点关键词",
        hardLabel: "排除",
        softLabel: "回避",
      },
    ],
    defaults: {
      prefer: [],
      avoid: [],
    },
    type: "location_preference",
    kind: "soft",
    counterpart: "location_filter",
    hint: "优先匹配指定内容的课程，尽量减少回避名单中的课程。",
  },
  {
    label: "课程性质",
    params: [
      {
        key: "prefer",
        kind: "textList",
        label: "课程性质",
        hardLabel: "只选",
        softLabel: "优先",
      },
      {
        key: "avoid",
        kind: "textList",
        label: "课程性质",
        hardLabel: "排除",
        softLabel: "回避",
      },
    ],
    defaults: {
      prefer: [],
      avoid: [],
    },
    type: "property_filter",
    kind: "hard",
    counterpart: "property_preference",
    hint: "只选名单中的任意一项均可，排除名单优先。",
  },
  {
    label: "课程性质",
    params: [
      {
        key: "prefer",
        kind: "textList",
        label: "课程性质",
        hardLabel: "只选",
        softLabel: "优先",
      },
      {
        key: "avoid",
        kind: "textList",
        label: "课程性质",
        hardLabel: "排除",
        softLabel: "回避",
      },
    ],
    defaults: {
      prefer: [],
      avoid: [],
    },
    type: "property_preference",
    kind: "soft",
    counterpart: "property_filter",
    hint: "优先匹配指定内容的课程，尽量减少回避名单中的课程。",
  },
  {
    label: "教学班余量",
    params: [
      {
        key: "minimum",
        kind: "number",
        label: "最低余量",
        placeholder: "按平均余量排序",
      },
    ],
    defaults: {
      minimum: null,
    },
    type: "capacity_min",
    kind: "hard",
    counterpart: "capacity",
    hint: "每个教学班都需达到最低余量。",
  },
  {
    label: "教学班余量",
    params: [
      {
        key: "minimum",
        kind: "number",
        label: "最低余量",
        placeholder: "按平均余量排序",
      },
    ],
    defaults: {
      minimum: null,
    },
    type: "capacity",
    kind: "soft",
    counterpart: "capacity_min",
    hint: "优先满足最低余量，留空时平均余量越多越好。",
  },
  {
    type: "free_days",
    label: "增加空闲天数",
    kind: "soft",
    defaults: {
      days: [],
    },
    params: [
      {
        key: "days",
        kind: "weekdays",
        label: "优先空出的星期",
      },
    ],
    hint: "优先空出完整的一天，留空时统计整周",
  },
  {
    type: "compact",
    label: "减少课间空档",
    kind: "soft",
    defaults: {},
    params: [],
  },
  {
    type: "keep_current",
    label: "保留当前教学班",
    kind: "soft",
    defaults: {
      statuses: ["selected", "pending"],
    },
    params: [
      {
        key: "statuses",
        kind: "statuses",
        label: "保留范围",
      },
    ],
    hint: "候选课程中，优先沿用勾选范围内的原教学班。",
  },
  {
    type: "fewer_courses",
    label: "减少课程门数",
    kind: "soft",
    defaults: {},
    params: [],
  },
];

export const defaults = {
  rules: [
    {
      id: "rule-no_conflict",
      type: "no_conflict",
      enabled: true,
      params: {},
    },
    {
      id: "rule-one_class_per_course",
      type: "one_class_per_course",
      enabled: true,
      params: {},
    },
    {
      id: "hard-include_selected",
      type: "include_selected",
      enabled: false,
      params: {
        statuses: ["selected"],
      },
    },
    {
      id: "hard-credit_cap",
      type: "credit_cap",
      enabled: true,
      params: {
        min: null,
        max: null,
        target: null,
      },
    },
    {
      id: "soft-prefer_free_slots",
      type: "prefer_free_slots",
      enabled: true,
      params: {
        cells: [1, 2, 3, 4, 5, 6, 7].flatMap((day) => [1, 2, 6, 11].map((period) => [day, period])),
        weeks: "all",
      },
    },
    {
      id: "soft-free_days",
      type: "free_days",
      enabled: true,
      params: {
        days: [],
      },
    },
    {
      id: "soft-credits",
      type: "credits",
      enabled: true,
      params: {
        min: null,
        max: null,
        target: null,
      },
    },
    {
      id: "soft-location_preference",
      type: "location_preference",
      enabled: true,
      params: {
        prefer: ["线上"],
        avoid: [],
      },
    },
    {
      id: "soft-compact",
      type: "compact",
      enabled: false,
      params: {},
    },
    {
      id: "soft-capacity",
      type: "capacity",
      enabled: true,
      params: {
        minimum: null,
      },
    },
    {
      id: "soft-keep_current",
      type: "keep_current",
      enabled: false,
      params: {
        statuses: ["selected", "pending"],
      },
    },
  ],
};
