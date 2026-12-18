import { useEffect, useMemo, useState } from "react";
import { useSnapshot } from "valtio";
import { CalendarDays, List, RefreshCw, Search } from "lucide-react";
import { state } from "../../app/state";
import { useAppContext } from "../../app/app-context";
import type { PublishedTimetable, Scope, TimetableOptions } from "../../../../server/client/timetables";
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
import { Dialog, DialogHeader, DialogTitle, DialogPopup, DialogPanel } from "../../components/ui/dialog";
import { Tabs, TabsList, TabsPanel, TabsTab } from "../../components/ui/tabs";
import { Spinner } from "../../components/ui/spinner";
import { WeekGrid } from "../../components/WeekGrid";
import { WeekSelect } from "../../components/WeekSelect";
import { maxWeek, maxJieci, weekdayNames } from "../../shared/constants";
import { load, select, type Form } from "./query";

type Choice = TimetableOptions["years"][number];
type Entry = PublishedTimetable["entries"][number];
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
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
function Filters({ form, scope, options }: { form: Form; scope: Scope; options: TimetableOptions }) {
  const snap = useSnapshot(form);
  const terms = options.terms.map((t) => ({
    ...t,
    label: /^\d+$/.test(t.label) ? "第 " + t.label + " 学期" : t.label,
  }));
  return (
    <fieldset disabled={snap.loading} className="flex flex-wrap items-center gap-1.5 min-w-0">
      <Picker
        label="学年"
        options={options.years}
        value={snap.year}
        onChange={(year) => select(form, { year })}
      />
      <Picker label="学期" options={terms} value={snap.term} onChange={(term) => select(form, { term })} />
      {scope === "class" && (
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
function when(item: Entry) {
  return [item.day && weekdayNames[item.day - 1], item.periods && item.periods + " 节", item.weeks]
    .filter(Boolean)
    .join(" · ");
}
function Results({ data, form }: { data: PublishedTimetable; form: Form }) {
  const { week } = useSnapshot(form);
  const [detail, setDetail] = useState<Entry | null>(null);
  const [list, setList] = useState(false);
  const { timed, other, periods, weeks } = useMemo(() => {
    const names = new Map<string, number>();
    let periods = maxJieci,
      weeks = maxWeek;
    const timed = [],
      other = [];
    for (const [index, item] of data.entries.entries()) {
      if (!item.slots.length) {
        other.push(item);
        continue;
      }
      for (const [w, , p] of item.slots) {
        weeks = Math.max(w, weeks);
        periods = Math.max(p, periods);
      }
      const key = item.courseCode || item.name;
      if (!names.has(key)) names.set(key, names.size % 8);
      timed.push({ ...item, index, color: names.get(key) });
    }
    return { timed, other, periods, weeks };
  }, [data]);
  if (!data.entries.length) return <div className="m-auto text-sm text-muted-foreground">该学期暂无课程</div>;
  const showList = list || !timed.length;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b text-xs text-muted-foreground">
        <span className="truncate mr-auto">
          {data.className && state.query.scope === "personal" ? data.className + " · " : ""}
          {data.entries.length} 条记录
        </span>
        {!showList && (
          <WeekSelect
            week={week}
            max={weeks}
            onChange={(value) => {
              form.week = value;
            }}
          />
        )}
        {timed.length > 0 && (
          <Button size="sm" variant="outline" onClick={() => setList(!list)}>
            {list ? (
              <>
                <CalendarDays />
                周课表
              </>
            ) : (
              <>
                <List />
                课程清单
              </>
            )}
          </Button>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-auto flex flex-col">
        {!showList && other.length > 0 && (
          <details className="shrink-0 border-b text-xs">
            <summary className="cursor-pointer py-2 px-3 text-muted-foreground hover:text-foreground">
              未排节次（{other.length}）
            </summary>
            {other.map((item, i) => (
              <CourseRow key={i} item={item} open={setDetail} />
            ))}
          </details>
        )}
        {showList ? (
          data.entries.map((item, i) => <CourseRow key={i} item={item} open={setDetail} />)
        ) : (
          <div className="flex-1 min-w-fit">
            <WeekGrid
              items={timed}
              week={week}
              merge
              periods={periods}
              renderCell={({ meetings, span }) =>
                meetings.length > 0 && (
                  <div className="week-block">
                    {meetings.map(({ item }) => (
                      <Button
                        key={item.index}
                        variant="ghost"
                        data-color={item.color}
                        className="week-course"
                        title={[item.name, item.teacher, item.location, when(item)]
                          .filter(Boolean)
                          .join(" · ")}
                        onClick={() => setDetail(item)}
                      >
                        <span>{item.name}</span>
                        {item.location && span >= 2 && <small>{item.location}</small>}
                        {item.teacher && span >= 3 && meetings.length === 1 && <small>{item.teacher}</small>}
                      </Button>
                    ))}
                  </div>
                )
              }
            />
          </div>
        )}
      </div>
      <Dialog
        open={!!detail}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <DialogPopup className="max-w-md">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="pr-7 text-base">{detail.name}</DialogTitle>
              </DialogHeader>
              <DialogPanel>
                <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
                  {[
                    ["时间", when(detail)],
                    ["教室", detail.location],
                    ["教师", detail.teacher],
                    ["学分", detail.credits],
                    ["课程号", detail.courseCode],
                    ["教学班", detail.section],
                    ["备注", detail.notes],
                  ].map(
                    ([label, value]) =>
                      value && (
                        <div className="contents" key={label}>
                          <dt className="text-muted-foreground">{label}</dt>
                          <dd className="break-all">{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
              </DialogPanel>
            </>
          )}
        </DialogPopup>
      </Dialog>
    </>
  );
}
function CourseRow({ item, open }: { item: Entry; open: (item: Entry) => void }) {
  return (
    <button
      className="w-full shrink-0 flex items-center justify-between gap-3 text-left border-b px-3 py-2 hover:bg-accent text-[13px]"
      onClick={() => open(item)}
    >
      <span className="min-w-0 break-words">
        {item.name}
        <span className="block text-muted-foreground text-xs">{when(item)}</span>
      </span>
      <span className="text-right text-xs">
        {item.teacher}
        <span className="block text-muted-foreground">{item.location}</span>
      </span>
    </button>
  );
}
export function TimetableQuery() {
  const app = useAppContext();
  const query = state.query;
  const { scope } = useSnapshot(query);
  const form = query[scope];
  const snap = useSnapshot(form);
  useEffect(() => {
    if (!form.options && !form.error) void load(query, app.showError);
  }, [app, form, query]);
  return (
    <TabsPanel value="query" className="min-h-0 flex flex-col overflow-hidden">
      <div className="flex flex-wrap gap-2 items-center px-3 py-2 border-b">
        <Tabs
          value={scope}
          onValueChange={(v) => {
            query.scope = v;
          }}
        >
          <TabsList aria-label="课表类型">
            <TabsTab value="personal">个人课表</TabsTab>
            <TabsTab value="class">班级课表</TabsTab>
          </TabsList>
        </Tabs>
        {snap.options && (
          <>
            <Filters form={form} scope={scope} options={form.options!} />
            <Button
              size="sm"
              variant={snap.result ? "outline" : "default"}
              disabled={scope === "class" && !snap.classId}
              loading={snap.loading}
              onClick={() => load(query, app.showError, !!snap.result)}
            >
              {snap.result ? (
                <>
                  <RefreshCw />
                  刷新
                </>
              ) : (
                <>
                  <Search />
                  查询
                </>
              )}
            </Button>
          </>
        )}
      </div>
      {snap.error && (
        <div
          role="alert"
          className="flex items-center justify-center gap-2 text-sm text-muted-foreground py-3 px-2"
        >
          {snap.error}
          {!snap.options && (
            <Button size="sm" variant="outline" onClick={() => load(query, app.showError)}>
              重新加载
            </Button>
          )}
        </div>
      )}
      {snap.result ? (
        <Results key={scope} form={form} data={form.result!} />
      ) : (
        !snap.error && (
          <div role="status" className="m-auto flex items-center gap-2 text-sm text-muted-foreground">
            {snap.loading || !snap.options ? (
              <>
                <Spinner />
                正在加载{snap.options ? "课表" : "查询选项"}…
              </>
            ) : scope === "class" ? (
              "选择学期和班级后查询"
            ) : (
              "选择学期后查询"
            )}
          </div>
        )
      )}
    </TabsPanel>
  );
}
