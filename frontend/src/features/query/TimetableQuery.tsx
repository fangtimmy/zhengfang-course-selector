import { useEffect, useMemo } from "react";
import { useSnapshot } from "valtio";
import { RefreshCw } from "lucide-react";
import { state } from "../../app/state";
import { useAppContext } from "../../app/app-context";
import type { QueryOptions, Source } from "../../../../server/client/course-query";
import { Button } from "../../components/ui/button";
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from "../../components/ui/select";
import {
  Combobox,
  ComboboxInput,
  ComboboxList,
  ComboboxItem,
  ComboboxPopup,
  ComboboxEmpty,
} from "../../components/ui/combobox";
import { TabsPanel } from "../../components/ui/tabs";
import { Spinner } from "../../components/ui/spinner";
import { TimetableView } from "../timetable/TimetableView";
import { load, select, type Form } from "./query";

type Choice = QueryOptions["years"][number];
function Picker({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Choice[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(v) => {
        if (v) onChange(v);
      }}
    >
      <SelectTrigger size="sm" className="w-auto" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}

function Filters({ form, source, options }: { form: Form; source: Source; options: QueryOptions }) {
  const snap = useSnapshot(form);
  const terms = options.terms.map((term) => ({
    ...term,
    label: /^\d+$/.test(term.label) ? "第 " + term.label + " 学期" : term.label,
  }));
  return (
    <fieldset disabled={snap.loading} className="flex flex-wrap items-center gap-1.5 min-w-0">
      {options.years.length > 0 && (
        <Picker
          label="学年"
          options={options.years}
          value={snap.year}
          onChange={(year) => select(form, { year })}
        />
      )}
      {options.terms.length > 0 && (
        <Picker label="学期" options={terms} value={snap.term} onChange={(term) => select(form, { term })} />
      )}
      {source === "class" && (
        <div className="w-52 max-w-full">
          <Combobox<Choice>
            items={options.classes}
            limit={60}
            autoHighlight
            disabled={snap.loading}
            value={options.classes.find((item) => item.value === snap.classId) ?? null}
            itemToStringLabel={(item) => item.label}
            itemToStringValue={(item) => item.value}
            onValueChange={(item) => select(form, { classId: item?.value ?? "" })}
          >
            <ComboboxInput size="sm" aria-label="搜索班级" placeholder="搜索班级" showClear />
            <ComboboxPopup className="min-w-64">
              <ComboboxEmpty>未找到班级</ComboboxEmpty>
              <ComboboxList>
                {(item: Choice) => (
                  <ComboboxItem key={item.value} value={item}>
                    {item.label}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxPopup>
          </Combobox>
        </div>
      )}
    </fieldset>
  );
}

function AcademicFilters({ form }: { form: Form }) {
  const snap = useSnapshot(form);
  const courses = snap.result?.courses ?? [];
  const statuses = new Map(courses.map((item) => [item.status.code, item.status.label]));
  statuses.set("studying", "在修");
  const terms = [...new Set(courses.map((item) => item.details.学期).filter(Boolean))].sort();
  return (
    <>
      <Picker
        label="修读状态"
        value={snap.status}
        options={[
          { value: "all", label: "全部状态" },
          ...Array.from(statuses, ([value, label]) => ({ value, label })),
        ]}
        onChange={(value) => {
          form.status = value;
        }}
      />
      {terms.length > 0 && (
        <Picker
          label="学期"
          value={snap.semester}
          options={[{ value: "all", label: "全部学期" }, ...terms.map((value) => ({ value, label: value }))]}
          onChange={(value) => {
            form.semester = value;
          }}
        />
      )}
    </>
  );
}

export function TimetableQuery() {
  const app = useAppContext();
  const query = state.query;
  const { source, sources } = useSnapshot(query);
  const form = query[source];
  const snap = useSnapshot(form);
  const needsClass = source === "class" && !snap.classId;
  const ready = !snap.loading && !snap.result && !snap.error && (!snap.options || !needsClass);
  useEffect(() => {
    if (ready && query.source === source) void load(query, app.showError);
  }, [ready, source, query, app]);
  const data = snap.result ? form.result : null;
  const courses = useMemo(() => {
    if (!data) return [];
    if (source !== "academic") return data.courses;
    return data.courses.filter(
      (course) =>
        (snap.status === "all" || course.status.code === snap.status) &&
        (snap.semester === "all" || course.details.学期 === snap.semester),
    );
  }, [source, data, snap.status, snap.semester]);
  const toolbar = (
    <>
      {sources.length > 0 && (
        <Select
          items={query.sources}
          value={source}
          onValueChange={(value) => {
            if (value) query.source = value;
          }}
        >
          <SelectTrigger size="sm" className="w-auto" aria-label="课表来源">
            <SelectValue />
          </SelectTrigger>
          <SelectPopup>
            {sources.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
      {source === "selected" && snap.options && (
        <Picker
          label="选课范围"
          value={snap.current ? "current" : "term"}
          options={[
            { value: "current", label: "当前选课" },
            { value: "term", label: "指定学期" },
          ]}
          onChange={(value) => select(form, { current: value === "current" })}
        />
      )}
      {source === "selected" && snap.current && data?.semester && (
        <span className="text-xs text-muted-foreground">
          {data.semester.year}–{Number(data.semester.year) + 1} 第{" "}
          {snap.options?.terms.find((t) => t.value === data.semester?.term)?.label ?? data.semester.term} 学期
        </span>
      )}
      {snap.options && snap.options.years.length > 0 && (source !== "selected" || !snap.current) && (
        <Filters key={source} form={form} source={source} options={form.options!} />
      )}
      {source === "academic" && data && <AcademicFilters form={form} />}
      {source === "selected" && data && !data.capabilities.enrollment && (
        <span className="text-xs text-muted-foreground">只读</span>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={needsClass && !!snap.options}
        loading={snap.loading}
        onClick={() => load(query, app.showError, true)}
      >
        <RefreshCw />
        {snap.error ? "重试" : "刷新"}
      </Button>
    </>
  );
  const notice = snap.error && (
    <div role="alert" className="shrink-0 border-b px-3 py-2 text-sm text-destructive">
      {snap.error}
    </div>
  );
  return (
    <TabsPanel value="timetable" className="min-h-0 flex flex-col overflow-hidden">
      {data ? (
        <TimetableView key={source} data={data} courses={courses} form={form} toolbar={toolbar} notice={notice} />
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-2 min-h-[34px] py-[3px] px-1.5 bg-card border-b border-border">
            {toolbar}
          </div>
          {notice}
          {!snap.error && (
            <div role="status" className="m-auto flex items-center gap-2 text-sm text-muted-foreground">
              {needsClass && snap.options ? (
                "选择班级查看课表"
              ) : (
                <>
                  <Spinner />
                  正在加载课表…
                </>
              )}
            </div>
          )}
        </>
      )}
    </TabsPanel>
  );
}
