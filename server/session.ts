import { readFile, writeFile } from "node:fs/promises";
import { Transport } from "./client/http";
import { Courses } from "./client/courses";
import { Academic } from "./client/academic";
import { Workspace } from "./schedule/workspace";
import { Events } from "./events";
import { ApiError, JobQueue, type Progress } from "./jobs";
import { addresses } from "./client/metadata";

interface Credentials {
  student_number: string;
  password: string;
  baseUrl?: string;
}
interface Login {
  baseUrl: string;
  studentNumber?: string;
  password?: string;
  cookies?: string;
  useSaved?: boolean;
  saveCredentials?: boolean;
  disableSslVerify?: boolean;
}
interface Account {
  student: string;
  courses: Courses;
  academic: Academic;
  schedule: Workspace;
}

export class Session {
  readonly events = new Events();
  readonly queue = new JobQueue((job) => this.events.emit("job", job));
  id = crypto.randomUUID();
  get snapshot() {
    return this.current?.courses.table;
  }
  private current?: Account;
  private expired = false;
  baseUrl = addresses[0].url;
  insecure = true;
  constructor(private credentialsFile = ".jwxt_credentials.json") {}
  get account() {
    if (!this.current) throw new ApiError("请先登录", "session_expired", 401);
    return this.current;
  }
  private async saved() {
    try {
      const credentials: Credentials = JSON.parse(await readFile(this.credentialsFile, "utf8"));
      if (credentials.student_number && credentials.password) return credentials;
    } catch {
      return undefined;
    }
  }
  async bootstrap() {
    const saved = await this.saved();
    const studentNumber = saved?.student_number || "";
    const courses = this.current?.courses;
    return {
      sessionId: this.id,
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
      timetable: courses?.table || null,
    };
  }
  reset(expired = false) {
    this.current?.schedule.invalidate();
    this.current = undefined;
    this.expired = expired;
    this.queue.reset();
    this.events.logs = [];
    this.id = crypto.randomUUID();
    this.events.emit("session", { expired, sessionId: this.id });
  }
  async login(p: Progress, data: Login) {
    const saved = data.useSaved ? await this.saved() : undefined;
    const baseUrl = data.baseUrl.replace(/\/+$/, "");
    if (
      data.useSaved &&
      (!saved || (saved.baseUrl ? saved.baseUrl !== baseUrl : !addresses.some((a) => a.url === baseUrl)))
    )
      throw new ApiError("请为此教务地址输入账号密码");
    let student = saved?.student_number || data.studentNumber || "";
    const password = saved?.password || data.password || "";
    const http = new Transport(baseUrl, data.disableSslVerify ?? this.insecure, this.events);
    p.report("正在验证登录", 0, 3);
    if (data.cookies) student = await http.useCookies(data.cookies, p.signal);
    else {
      if (!student || !password) throw new ApiError("学号和密码不能为空");
      await http.login(student, password, p.signal);
    }
    p.report("正在获取课程大类", 1, 3);
    const courses = new Courses(http);
    const categories = await courses.index(p.signal);
    p.report("正在获取个人课表", 2, 3);
    const timetable = await courses.refreshTable(p.signal);
    p.signal.throwIfAborted();
    if (data.saveCredentials && !data.useSaved && !data.cookies)
      await writeFile(this.credentialsFile, JSON.stringify({ student_number: student, password, baseUrl }), {
        mode: 0o600,
      });
    this.reset();
    this.baseUrl = baseUrl;
    this.insecure = http.insecure;
    this.current = {
      student,
      courses,
      academic: new Academic(http, student),
      schedule: new Workspace(courses),
    };
    return {
      ok: true,
      sessionId: this.id,
      studentNumber: student,
      categories,
      tree: courses.tree(),
      timetable,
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
