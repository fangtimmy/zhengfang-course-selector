import { ref } from "valtio";
import type { PublishedTimetable, Scope, TimetableOptions } from "../../../../server/client/timetables";
import { apiGet, RequestError } from "../../api/client";

function form() {
  return {
    options: null as TimetableOptions | null,
    year: "",
    term: "",
    classId: "",
    week: 0,
    result: null as PublishedTimetable | null,
    loading: false,
    error: "",
  };
}
export function createQueryState() {
  return { scope: "personal" as Scope, personal: form(), class: form() };
}
type Query = ReturnType<typeof createQueryState>;
export type Form = Query[Scope];
export function select(form: Form, values: Partial<Pick<Form, "year" | "term" | "classId">>) {
  Object.assign(form, values, { result: null, error: "", week: 0 });
}
export async function load(query: Query, onError: (error: unknown) => void, refresh = false) {
  const scope = query.scope;
  const current = query[scope];
  if (current.loading) return;
  current.loading = true;
  current.error = "";
  try {
    if (!current.options) {
      const options = await apiGet<TimetableOptions>("/api/timetables/options?scope=" + scope);
      // The full class directory is immutable. Keep it out of the reactive proxy graph.
      current.options = ref(options);
      current.year = options.year;
      current.term = options.term;
      return;
    }
    const params = new URLSearchParams({ year: current.year, term: current.term });
    if (scope === "class") {
      if (!current.classId) return;
      params.set("classId", current.classId);
    }
    if (refresh) params.set("refresh", "1");
    const data = await apiGet<PublishedTimetable>("/api/timetables/query?" + params);
    current.result = ref(data);
    current.week = 0;
  } catch (error) {
    if (
      error instanceof RequestError &&
      ["session_changed", "session_expired", "cancelled"].includes(error.code)
    )
      onError(error);
    else current.error = error instanceof Error ? error.message : String(error);
  } finally {
    current.loading = false;
  }
}
