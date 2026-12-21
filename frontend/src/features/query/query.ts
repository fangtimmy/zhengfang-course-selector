import { ref } from "valtio";
import type { QueryInput, QueryOptions, QueryResult, Source } from "../../../../server/client/course-query";
import { apiGet, apiPost, RequestError } from "../../api/client";

function form() {
  return {
    options: null as QueryOptions | null,
    year: "",
    term: "",
    classId: "",
    current: true,
    week: 0,
    list: false,
    hiddenColumns: [] as string[],
    status: "studying",
    semester: "all",
    result: null as QueryResult | null,
    loading: false,
    error: "",
  };
}
export function createQueryState() {
  return {
    source: "selected" as Source,
    sources: [] as { value: Source; label: string }[],
    selected: form(),
    personal: form(),
    class: form(),
    academic: form(),
    textbooks: form(),
  };
}
type Query = ReturnType<typeof createQueryState>;
export type Form = Query[Source];

export function select(form: Form, values: Partial<Pick<Form, "year" | "term" | "classId" | "current">>) {
  Object.assign(form, values, { result: null, error: "", week: 0, list: false });
}

export function timetableRequest(source: Source, form: Form, refresh = false): QueryInput {
  const { year, term, classId } = form;
  if (source === "academic") return { source, refresh };
  if (source === "selected" && form.current) return { source, refresh };
  if (source === "class") return { source, year, term, classId, refresh };
  return { source, year, term, refresh };
}

export async function load(query: Query, onError: (error: unknown) => void, refresh = false) {
  const source = query.source;
  const current = query[source];
  if (current.loading) return;
  current.loading = true;
  current.error = "";
  try {
    if (!query.sources.length) query.sources = await apiGet("/api/timetables/sources");
    if (source !== query.source) return;
    if (!current.options) {
      const options = await apiGet<QueryOptions>("/api/timetables/options?source=" + source);
      current.options = ref(options);
      current.year = options.year;
      current.term = options.term;
    }
    if (source !== query.source || (source === "class" && !current.classId)) return;
    const payload = timetableRequest(source, current, refresh);
    const result = await apiPost<QueryResult>("/api/timetables/query", payload);
    if ("year" in payload && (payload.year !== current.year || payload.term !== current.term)) return;
    if (payload.source === "class" && payload.classId !== current.classId) return;
    if (payload.source === "selected" && current.current !== !payload.year) return;
    current.result = ref(result);
    if (source === "selected" && current.current && result.semester) {
      current.year = result.semester.year;
      current.term = result.semester.term;
    }
    if (source === "academic" && !result.courses.some((course) => course.details.学期 === current.semester))
      current.semester = "all";
  } catch (error) {
    if (error instanceof RequestError && ["session_changed", "session_expired"].includes(error.code))
      onError(error);
    current.error = error instanceof Error ? error.message : String(error);
  } finally {
    current.loading = false;
  }
}
