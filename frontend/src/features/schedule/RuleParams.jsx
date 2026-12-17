import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { WEEKDAY_LABELS } from "./SlotGrid.jsx";

/** 只在失焦/回车时提交，避免打字过程中把 "1-" 这类中间态发给后端。 */
function ValueInput({ value, format, parse, onCommit, ...props }) {
  const [text, setText] = useState(() => format(value));

  // 只跟随外部值同步；format 每次渲染都是新函数，放进依赖会导致打字被重置
  useEffect(() => {
    setText(format(value));
  }, [value]);

  function commit() {
    const next = parse(text);
    if (next === undefined) {
      setText(format(value));
      return;
    }
    if (next !== value) onCommit(next);
  }

  return (
    <Input
      {...props}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

export function parsePeriods(text) {
  const values = new Set();
  for (const part of String(text || "").split(/[,，\s、]+/)) {
    if (!part) continue;
    if (part.includes("-")) {
      const [start, end] = part.split("-").map((item) => Number(item));
      if (Number.isFinite(start) && Number.isFinite(end)) {
        for (let value = Math.min(start, end); value <= Math.max(start, end); value += 1) values.add(value);
      }
    } else {
      const value = Number(part);
      if (Number.isFinite(value)) values.add(value);
    }
  }
  return [...values].filter((value) => value >= 1 && value <= 13).sort((a, b) => a - b);
}

export function formatPeriods(list) {
  const sorted = [...new Set((list || []).map(Number).filter((value) => Number.isFinite(value)))].sort((a, b) => a - b);
  const parts = [];
  let start = null;
  let prev = null;
  for (const value of sorted) {
    if (start === null) {
      start = value;
      prev = value;
      continue;
    }
    if (value === prev + 1) {
      prev = value;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = value;
    prev = value;
  }
  if (start !== null) parts.push(start === prev ? `${start}` : `${start}-${prev}`);
  return parts.join(",");
}

function WeekdayPicker({ value, onChange }) {
  const active = new Set(value || []);
  return (
    <div className="flex flex-wrap items-center gap-1">
      {WEEKDAY_LABELS.map((label, index) => {
        const day = index + 1;
        const checked = active.has(day);
        return (
          <Button
            key={label}
            aria-pressed={checked}
            size="xs"
            variant={checked ? "default" : "outline"}
            onClick={() => {
              const next = new Set(active);
              if (checked) next.delete(day);
              else next.add(day);
              onChange([...next].sort((a, b) => a - b));
            }}
          >
            {label.replace("周", "")}
          </Button>
        );
      })}
    </div>
  );
}

function WeeksPicker({ value, onChange, catalogs }) {
  const options = catalogs?.weeks || [
    { value: "all", label: "全部周" },
    { value: "odd", label: "单周" },
    { value: "even", label: "双周" },
  ];
  const known = options.some((option) => option.value === value);
  return (
    <Select value={value || "all"} onValueChange={(next) => onChange(next)}>
      <SelectTrigger className="w-auto min-w-[92px]" size="sm" aria-label="周次">
        <SelectValue>
          {(selected) => options.find((option) => option.value === selected)?.label || selected}
        </SelectValue>
      </SelectTrigger>
      <SelectPopup>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
        {!known && value ? <SelectItem value={value}>{value}</SelectItem> : null}
      </SelectPopup>
    </Select>
  );
}

/** 根据规则目录里的 params 描述渲染参数控件。 */
export function ParamEditor({ kind, value, onChange, catalogs }) {
  if (kind === "weekdays") {
    return <WeekdayPicker value={value} onChange={onChange} />;
  }
  if (kind === "weeks") {
    return <WeeksPicker value={value} onChange={onChange} catalogs={catalogs} />;
  }
  if (kind === "periods") {
    return (
      <ValueInput
        aria-label="节次"
        className="w-24"
        format={formatPeriods}
        parse={(text) => {
          const parsed = parsePeriods(text);
          return parsed.length ? parsed : undefined;
        }}
        placeholder="1-2"
        value={value}
        onCommit={onChange}
      />
    );
  }
  if (kind === "number") {
    return (
      <ValueInput
        aria-label="数值"
        className="w-20"
        format={(item) => (item === null || item === undefined ? "" : String(item))}
        parse={(text) => {
          const trimmed = text.trim();
          if (!trimmed) return null;
          const parsed = Number(trimmed);
          return Number.isFinite(parsed) ? parsed : undefined;
        }}
        placeholder="不填"
        type="number"
        value={value}
        onCommit={onChange}
      />
    );
  }
  return (
    <ValueInput
      aria-label="列表"
      className="w-full max-w-[280px]"
      format={(item) => (Array.isArray(item) ? item.join("，") : String(item ?? ""))}
      parse={(text) => {
        const parts = text
          .replace(/，/g, ",")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
        return [...new Set(parts)];
      }}
      placeholder="逗号分隔"
      value={value}
      onCommit={onChange}
    />
  );
}
