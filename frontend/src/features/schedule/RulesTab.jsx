import { useState } from "react";
import { useSnapshot } from "valtio";
import { useAppContext } from "../../app/app-context.jsx";
import { state } from "../../app/state.js";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { Switch } from "../../components/ui/switch";
import { ParamEditor } from "./RuleParams.jsx";
import { Plus, Trash2 } from "lucide-react";

const TIERS = [1, 2, 3, 4, 5];

function normalizeNumber(value, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.round(parsed * 100) / 100;
}

function AddRuleBar({ catalog, onAdd }) {
  const [type, setType] = useState(catalog[0]?.type || "");
  if (!catalog.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Select value={type} onValueChange={(next) => setType(next)}>
        <SelectTrigger aria-label="规则类型" className="w-[190px] min-w-[190px] shrink-0" size="sm">
          <SelectValue>
            {(value) => catalog.find((spec) => spec.type === value)?.label || value}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {catalog.map((spec) => (
            <SelectItem key={spec.type} value={spec.type}>
              {spec.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      <Button size="sm" variant="outline" onClick={() => type && onAdd(type)}>
        <Plus aria-hidden="true" />添加规则
      </Button>
    </div>
  );
}

function RuleRow({ rule, spec, catalogs, onPatch, onRemove }) {
  const soft = spec?.kind === "soft";
  const builtin = Boolean(spec?.builtin);
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-2.5 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <Switch
          aria-label={`${spec?.label || rule.type} 启用`}
          checked={Boolean(rule.enabled)}
          onCheckedChange={(checked) => onPatch({ enabled: Boolean(checked) })}
        />
        <span className={rule.enabled ? "text-[12px] font-medium" : "text-[12px] font-medium text-muted-foreground"}>
          {spec?.label || rule.type}
        </span>
        {builtin ? <Badge size="sm" variant="secondary">内置</Badge> : null}
        <Badge size="sm" variant={soft ? "outline" : "info"}>{soft ? "偏好" : "硬规则"}</Badge>
        {soft ? (
          <>
            <Select value={String(rule.tier ?? 1)} onValueChange={(next) => onPatch({ tier: Number(next) })}>
              <SelectTrigger aria-label="优先级层" className="w-[86px] min-w-[86px] shrink-0" size="sm">
                <SelectValue>{(value) => `第 ${value} 层`}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {TIERS.map((tier) => (
                  <SelectItem key={tier} value={String(tier)}>
                    第 {tier} 层
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <Input
              aria-label="权重"
              className="w-16"
              min="0"
              size="sm"
              step="0.1"
              type="number"
              value={rule.weight ?? 0}
              onChange={(event) => onPatch({ weight: normalizeNumber(event.target.value) })}
            />
          </>
        ) : null}
        {builtin ? null : (
          <Button
            aria-label="删除规则"
            className="ms-auto"
            size="icon-xs"
            variant="ghost"
            onClick={onRemove}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </div>
      <div className="ps-0.5">
        {spec?.params?.length ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {spec.params.map((field) => (
              <div key={field.key} className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted-foreground">{field.label}</span>
                <ParamEditor
                  catalogs={catalogs}
                  kind={field.kind}
                  value={(rule.params || {})[field.key]}
                  onChange={(value) => onPatch({ params: { ...rule.params, [field.key]: value } })}
                />
              </div>
            ))}
          </div>
        ) : null}
        {spec?.hint ? <div className="text-[11px] text-muted-foreground">{spec.hint}</div> : null}
      </div>
    </div>
  );
}

export function RulesTab() {
  const app = useAppContext();
  const snap = useSnapshot(state);
  const rulesDoc = snap.schedule.rules;
  const catalogs = snap.schedule.catalogs || { rules: [], weeks: [] };
  const credit = snap.schedule.credit || { max: 0, current: 0, remaining: 0 };

  if (!rulesDoc) return <div className="p-3 text-[12px] text-muted-foreground">规则尚未加载</div>;

  const rules = rulesDoc.rules || [];
  const specs = new Map((catalogs.rules || []).map((spec) => [spec.type, spec]));
  const catalog = catalogs.rules || [];
  const addable = catalog.filter((spec) => !spec.builtin);
  const enabled = rules.filter((rule) => rule.enabled).length;

  function commit(nextRules) {
    const next = { ...rulesDoc, rules: nextRules };
    state.schedule.rules = next;
    app.schedule.saveRules(next).catch(app.showError);
  }

  function addRule(type) {
    const spec = specs.get(type);
    const used = new Set(rules.map((rule) => rule.id));
    let id = `${spec?.kind === "soft" ? "soft" : "hard"}-${type}`;
    let suffix = 2;
    while (used.has(id)) {
      id = `${spec?.kind === "soft" ? "soft" : "hard"}-${type}-${suffix}`;
      suffix += 1;
    }
    const rule = {
      id,
      type,
      enabled: true,
      params: { ...(spec?.defaults || {}) },
    };
    if (spec?.kind === "soft") {
      rule.tier = spec.tier ?? 2;
      rule.weight = spec.weight ?? 0.5;
    }
    commit([...rules, rule]);
  }

  function patchRule(id, patch) {
    commit(
      rules.map((rule) =>
        rule.id === id ? { ...rule, ...patch, params: patch.params ? { ...rule.params, ...patch.params } : rule.params } : rule
      )
    );
  }

  function removeRule(id) {
    commit(rules.filter((rule) => rule.id !== id));
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-auto p-2">
      <div className="flex flex-col gap-1">
        <AddRuleBar catalog={addable} onAdd={addRule} />
        <div className="text-[11px] text-muted-foreground">
          共 {rules.length} 条规则，启用 {enabled} 条。硬规则命中即排除教学班；偏好规则只影响排序（先比第 1 层，
          同层按权重加权）。内置规则不能删除，但可以关掉或改参数。
        </div>
        <div className="text-[11px] text-muted-foreground">
          当前已选 {credit.current} / 上限 {credit.max} 学分，剩余 {credit.remaining}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        {rules.map((rule) => (
          <RuleRow
            key={rule.id}
            catalogs={catalogs}
            rule={rule}
            spec={specs.get(rule.type)}
            onPatch={(patch) => patchRule(rule.id, patch)}
            onRemove={() => removeRule(rule.id)}
          />
        ))}
      </div>
    </div>
  );
}
