import { Accounts } from "./accounts";
import { Transport } from "./client/http";
import { Courses } from "./client/courses";
import { Academic } from "./client/academic";
import { Timetables } from "./client/timetables";
import { Textbooks } from "./client/textbooks";
import { CourseQuery } from "./client/course-query";
import { Workspace } from "./schedule/workspace";
import { Events } from "./events";
import { ApiError, JobQueue, type Progress } from "./jobs";
import { addresses } from "./client/metadata";

interface Login {
  accountId?: string;
  baseUrl: string;
  studentNumber?: string;
  password?: string;
  cookies?: string;
  useSaved?: boolean;
  saveCredentials?: boolean;
  disableSslVerify?: boolean;
}
interface Account {
  id: string;
  student: string;
  courses: Courses;
  academic: Academic;
  timetables: Timetables;
  courseQuery: CourseQuery;
  schedule: Workspace;
}

export class Session {
  readonly events = new Events();
  readonly queue = new JobQueue((job) => this.events.emit("job", job));
  id = crypto.randomUUID();
  get snapshot() {
    return this.current?.courses.snapshot;
  }
  private current?: Account;
  private readonly sessions = new Map<string, Account>();
  private readonly profiles: Accounts;
  private expired = false;
  baseUrl: string;
  insecure = true;
  constructor(credentialsFile = ".jwxt_credentials.json") {
    this.profiles = new Accounts(credentialsFile);
    this.baseUrl = this.profiles.lastBaseUrl;
  }
  get account() {
    if (!this.current) throw new ApiError("请先登录", "session_expired", 401);
    return this.current;
  }
  accounts() {
    const accounts = this.profiles.saved.map(({ id, student_number, baseUrl }) => ({
      id,
      studentNumber: student_number,
      baseUrl: baseUrl ?? this.sessions.get(id)?.courses.http.baseUrl ?? null,
      saved: true,
      loggedIn: this.sessions.has(id),
    }));
    for (const { id, student, courses } of this.sessions.values()) {
      if (!accounts.some((row) => row.id === id))
        accounts.push({
          id,
          studentNumber: student,
          baseUrl: courses.http.baseUrl,
          saved: false,
          loggedIn: true,
        });
    }
    return { accounts, activeAccountId: this.current?.id ?? null, sessionId: this.id };
  }
  bootstrap() {
    const saved =
      this.profiles.saved.find((a) => a.id === this.current?.id) ??
      this.profiles.saved.find((a) => a.baseUrl === this.baseUrl) ??
      this.profiles.saved[0];
    const studentNumber = saved?.student_number || "";
    const courses = this.current?.courses;
    return {
      ...this.accounts(),
      studentNumber: this.current?.student,
      addressChoices: addresses,
      savedCredentials: {
        available: !!saved,
        studentNumber,
        masked: studentNumber.replace(/(?<=^..).(?=..)/g, "*"),
      },
      authenticated: !!courses,
      sessionExpired: this.expired,
      baseUrl: this.baseUrl,
      disableSslVerify: this.insecure,
      categories: { items: courses?.categories || [] },
      tree: courses?.tree() || { items: [] },
      timetable: this.snapshot ?? null,
    };
  }
  private activate(account?: Account, expired = false) {
    this.current = account;
    if (account) {
      this.baseUrl = account.courses.http.baseUrl;
      this.insecure = account.courses.http.insecure;
    }
    this.expired = expired;
    this.queue.reset();
    this.events.logs = [];
    this.id = crypto.randomUUID();
    this.events.emit("session", { expired, sessionId: this.id });
  }
  reset(expired = false) {
    if (this.current) {
      this.current.schedule.invalidate();
      this.sessions.delete(this.current.id);
    }
    this.activate(undefined, expired);
  }
  switchAccount(id: string) {
    const account = this.sessions.get(id);
    if (!account) throw new ApiError("账号未登录，请重新登录", "account_offline", 409);
    if (account !== this.current) {
      this.profiles.remember(account.courses.http.baseUrl);
      this.activate(account);
    }
    return this.accounts();
  }
  forget(id: string) {
    this.profiles.forget(id);
    const result = this.accounts();
    this.events.emit("accounts", result);
    return result;
  }
  async login(p: Progress, data: Login) {
    const baseUrl = data.baseUrl.replace(/\/+$/, "");
    const saved = data.useSaved
      ? this.profiles.forLogin(baseUrl, data.accountId, data.studentNumber?.trim())
      : undefined;
    let student = saved?.student_number || data.studentNumber?.trim() || "";
    const password = saved?.password || data.password || "";
    const http = new Transport(baseUrl, data.disableSslVerify ?? this.insecure, this.events);
    p.report("正在验证登录");
    if (data.cookies) http.useCookies(data.cookies);
    else {
      if (!student || !password) throw new ApiError("学号和密码不能为空");
      await http.login(student, password, p.signal);
    }
    p.report("正在确认教务身份");
    const identity = await http.identity(p.signal);
    if (data.cookies) student = identity;
    p.signal.throwIfAborted();
    const courses = new Courses(http);
    const previous = [...this.sessions.values()].find(
      (a) => student && a.student === student && a.courses.http.baseUrl === baseUrl,
    );
    const id = saved?.id || this.profiles.find(student, baseUrl)?.id || previous?.id || crypto.randomUUID();
    const remember = !!saved || (data.saveCredentials && !data.cookies);
    this.profiles.remember(
      baseUrl,
      remember ? { id, student_number: student, password, baseUrl } : undefined,
    );
    const timetables = new Timetables(http);
    const academic = new Academic(http, student);
    const textbooks = new Textbooks(http);
    const account = {
      id,
      student,
      courses,
      academic,
      timetables,
      courseQuery: new CourseQuery(timetables, courses, academic, textbooks),
      schedule: new Workspace(courses),
    };
    this.sessions.get(id)?.schedule.invalidate();
    this.sessions.set(id, account);
    this.activate(account);
    return {
      ok: true,
      sessionId: this.id,
      accountId: id,
      studentNumber: student,
    };
  }
  settings(disable?: boolean) {
    if (disable != null) {
      this.insecure = disable;
      if (this.current) this.current.courses.http.insecure = disable;
    }
    return { disableSslVerify: this.insecure };
  }
  async probe(p: Progress, addresses: { url: string; label?: string }[], insecure = this.insecure) {
    const items = [];
    for (const [i, entry] of addresses.entries()) {
      p.report(entry.label || entry.url, i, addresses.length);
      const start = performance.now();
      const url = /^https?:/i.test(entry.url) ? entry.url : "https://" + entry.url;
      try {
        const response = await fetch(url, {
          signal: AbortSignal.any([p.signal, AbortSignal.timeout(5000)]),
          tls: { rejectUnauthorized: !insecure },
        });
        await response.body?.cancel();
        items.push({
          ...entry,
          url,
          status: response.status,
          ok: response.ok,
          ms: Math.round(performance.now() - start),
          message: response.statusText,
        });
      } catch {
        p.signal.throwIfAborted();
        items.push({
          ...entry,
          url,
          ok: false,
          ms: Math.round(performance.now() - start),
          message: "连接失败",
        });
      }
    }
    return { items };
  }
}
