import { CookieJar } from "tough-cookie";
import { constants, createPublicKey, publicEncrypt } from "node:crypto";
import { ApiError } from "../jobs";
import type { Events } from "../events";

export type Fields = Record<string, string>;
export type Row = Record<string, string | number | undefined>;
export function sessionExpired() {
  return new ApiError("教务会话已过期，请重新登录", "session_expired", 401);
}

export class Transport {
  private jar = new CookieJar();
  constructor(
    readonly baseUrl: string,
    public insecure: boolean,
    private events: Events,
  ) {}
  async login(student: string, password: string, signal: AbortSignal) {
    const key = await this.json<{ modulus: string; exponent: string }>(
      "/xtgl/login_getPublicKey.html",
      signal,
    );
    const encode = (s: string) => Buffer.from(s, "base64").toString("base64url");
    const publicKey = createPublicKey({
      format: "jwk",
      key: { kty: "RSA", n: encode(key.modulus), e: encode(key.exponent) },
    });
    const mm = publicEncrypt(
      { key: publicKey, padding: constants.RSA_PKCS1_PADDING },
      Buffer.from(password),
    ).toString("base64");
    await this.request("/xtgl/login_slogin.html", signal, { language: "zh_CN", yhm: student, mm }, true);
  }
  useCookies(input: string) {
    const pairs = input
      .replace(/^\s*cookie\s*:/gim, "")
      .split(/[;\n]/)
      .map((v) => v.trim())
      .filter((v) => v.includes("="));
    if (!pairs.length) throw new ApiError("请输入有效的 Cookie");
    const names = pairs.map((v) => v.split("=")[0]);
    pairs.forEach((pair, i) => {
      const path = names.lastIndexOf(names[i]) > i ? "/jwglxt" : "/";
      this.jar.setCookieSync(`${pair}; Path=${path}`, this.baseUrl);
    });
  }
  async identity(signal: AbortSignal) {
    const html = await this.request(
      "/xtgl/index_cxYhxxIndex.html?xt=jw&localeKey=zh_CN&gnmkdm=index",
      signal,
    );
    const student = html.match(/xh_id=([^&"'\s]+)/)?.[1] || "";
    if (!student && !html.includes("media-heading")) throw sessionExpired();
    return student;
  }
  async json<T>(path: string, signal: AbortSignal, data?: Fields): Promise<T> {
    const text = await this.request(path, signal, data);
    try {
      return JSON.parse(text);
    } catch {
      throw new ApiError("教务返回的数据格式异常", "upstream_error", 502);
    }
  }
  async request(path: string, signal: AbortSignal, data?: Fields, login = false): Promise<string> {
    let url = new URL(this.baseUrl + "/jwglxt" + path);
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(50_000)]);
    for (let hop = 0; hop < 5; hop++) {
      deadline.throwIfAborted();
      const method = data ? "POST" : "GET";
      const info = { type: "request" as const, requestId: crypto.randomUUID(), path: url.pathname, method };
      const start = performance.now();
      this.events.log(url.pathname, { ...info, phase: "start" });
      let status: number | undefined;
      try {
        const response = await fetch(url, {
          method,
          redirect: "manual",
          signal: deadline,
          tls: { rejectUnauthorized: !this.insecure },
          headers: {
            Cookie: this.jar.getCookieStringSync(url.href),
            "User-Agent": "Mozilla/5.0 JWXT-Web/2.0",
            Accept: "application/json, text/javascript, */*; q=0.01",
          },
          body: data ? new URLSearchParams(data) : undefined,
        });
        status = response.status;
        for (const cookie of response.headers.getSetCookie())
          this.jar.setCookieSync(cookie, url.href, { ignoreError: true });
        if (login) {
          await response.body?.cancel();
          if (status !== 302) throw new ApiError("登录失败，请检查学号和密码", "login_failed", 401);
          return "";
        }
        const location = response.headers.get("location");
        if (location && status >= 300 && status < 400) {
          await response.body?.cancel();
          const next = new URL(location, url);
          if (next.origin !== url.origin || /login_slogin/i.test(next.pathname)) throw sessionExpired();
          if (data && (status === 307 || status === 308))
            throw new ApiError("上游要求重定向提交，请检查教务地址", "upstream_error", 502);
          url = next;
          data = undefined;
          continue;
        }
        const text = await response.text();
        if (status === 401 || /<(?:input|form)\b[^>]*(?:login_slogin|(?:id|name)=['"]yhm['"])/i.test(text))
          throw sessionExpired();
        if (!response.ok) throw new ApiError(`教务请求失败 HTTP ${status}`, "upstream_error", 502);
        return text;
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof ApiError) throw error;
        if (deadline.aborted) throw new ApiError("教务响应超时", "timeout", 504);
        throw new ApiError("教务连接失败，请检查网络和教务地址", "upstream_error", 502);
      } finally {
        this.events.log(info.path, {
          ...info,
          phase: "finish",
          status,
          ms: Math.round(performance.now() - start),
        });
      }
    }
    throw new ApiError("过多重定向", "upstream_error", 502);
  }
}
