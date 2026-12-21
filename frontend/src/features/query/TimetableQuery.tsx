import { useEffect, useMemo } from "react";
import { useSnapshot } from "valtio";
import { state } from "../../app/state";
import { useAppContext } from "../../app/app-context";
import type { QueryOptions, Source } from "../../../../server/client/course-query";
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
import { academicCourses } from "../../../../shared/timetable";

type Choice = QueryOptions["years"][number];
function Picker({
  label,
  selectedLabel,
  options,
  value,
  onChange,
}: {
  label: string;
  selectedLabel?: string;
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
      <SelectTrigger variant="ghost" size="sm" aria-label={label}>
        <SelectValue>{selectedLabel}</SelectValue>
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
  const semesters = options.years.flatMap((year) =>
    options.terms.map((term) => {
      const yearLabel = year.label.replace(/^(\d{4})-\d{2}(\d{2})$/, "$1–$2");
      const season =
        ({ "1": "秋", "2": "春", "3": "第 3 学期" } as Record<string, string>)[term.label] ?? term.label;
      return {
        year: year.value,
        term: term.value,
        value: year.value + "/" + term.value,
        label: yearLabel + " " + season,
      };
    }),
  );
  const selection = source === "selected";
  const current = selection && snap.current;
  const activeSemester =
    current && snap.result?.semester
      ? semesters.find((item) => item.year === snap.year && item.term === snap.term)
      : undefined;
  const choices: Choice[] = selection ? [{ label: "当前选课", value: "current" }, ...semesters] : semesters;
  return (
    <fieldset disabled={snap.loading} className="flex flex-wrap items-center gap-1 min-w-0">
      <Picker
        label="学期"
        selectedLabel={activeSemester?.label}
        options={choices}
        value={current ? "current" : snap.year + "/" + snap.term}
        onChange={(value) => {
          const semester = semesters.find((item) => item.value === value);
          if (semester) select(form, { year: semester.year, term: semester.term, current: false });
          else if (value === "current") select(form, { current: true });
        }}
      />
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
    return academicCourses(data.courses, snap.status, snap.semester);
  }, [source, data, snap.status, snap.semester]);
  const toolbar = (
    <>
      {sources.length > 0 && (
        <Select
          items={query.sources}
          value={source}
          onValueChange={(value) => {
            if (value && value !== source) {
              query[value].week = 0;
              query[value].list = false;
              query.source = value;
            }
          }}
        >
          <SelectTrigger variant="ghost" size="sm" aria-label="课表来源">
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
      {snap.options && snap.options.years.length > 0 && (
        <Filters key={source} form={form} source={source} options={form.options!} />
      )}
      {source === "academic" && data && <AcademicFilters form={form} />}
    </>
  );
  const notice = snap.error && (
    <div role="alert" className="shrink-0 border-b px-3 py-2 text-sm text-destructive">
      {snap.error}
    </div>
  );
  return (
    <TabsPanel value="timetable" className="min-h-0 flex flex-col overflow-hidden">
      <TimetableView
        key={source}
        data={data}
        courses={courses}
        form={form}
        filters={toolbar}
        refresh={() => void load(query, app.showError, true)}
      >
        {notice}
        {!data && !snap.error && (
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
      </TimetableView>
    </TabsPanel>
  );
}
