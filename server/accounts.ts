import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { ApiError } from "./jobs";
import { addresses } from "./client/metadata";

const address = z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, ""));
const legacy = z.object({
  student_number: z.string().min(1),
  password: z.string().min(1),
  baseUrl: address.optional(),
});
const credential = legacy.extend({ id: z.string().min(1) });
const preferences = z.object({ lastBaseUrl: address, accounts: z.array(credential) });
type Preferences = z.infer<typeof preferences>;
type Credential = z.infer<typeof credential>;

// Only password logins explicitly saved by the user have a credential on disk.
export class Accounts {
  private data: Preferences = { lastBaseUrl: addresses[0].url, accounts: [] };
  private unreadable = false;
  constructor(private file: string) {
    try {
      const stored = JSON.parse(readFileSync(file, "utf8"));
      const old = legacy.safeParse(stored);
      this.data = old.success
        ? {
            lastBaseUrl: old.data.baseUrl || addresses[0].url,
            accounts: [{ id: crypto.randomUUID(), ...old.data }],
          }
        : preferences.parse(stored);
    } catch (error) {
      this.unreadable = (error as NodeJS.ErrnoException).code !== "ENOENT";
    }
  }
  get lastBaseUrl() {
    return this.data.lastBaseUrl;
  }
  get saved() {
    return this.data.accounts;
  }
  find(student: string, baseUrl: string) {
    return (
      this.saved.find((entry) => entry.student_number === student && entry.baseUrl === baseUrl) ??
      this.saved.find(
        (entry) =>
          entry.student_number === student && !entry.baseUrl && addresses.some((a) => a.url === baseUrl),
      )
    );
  }
  forLogin(baseUrl: string, accountId?: string, student?: string) {
    const matches = this.saved.filter(
      (entry) =>
        (accountId ? entry.id === accountId : !student || entry.student_number === student) &&
        (entry.baseUrl ? entry.baseUrl === baseUrl : addresses.some((a) => a.url === baseUrl)),
    );
    if (matches.length !== 1) throw new ApiError("请选择对应教务地址的已保存账号");
    return matches[0];
  }
  remember(lastBaseUrl: string, entry?: Credential) {
    if (!entry && lastBaseUrl === this.lastBaseUrl) return;
    const accounts = entry ? [entry, ...this.saved.filter((item) => item.id !== entry.id)] : this.saved;
    this.persist({ lastBaseUrl, accounts });
  }
  forget(id: string) {
    const accounts = this.saved.filter((item) => item.id !== id);
    if (accounts.length === this.saved.length) throw new ApiError("找不到已保存的账号", "not_found", 404);
    this.persist({ ...this.data, accounts });
  }
  private persist(next: Preferences) {
    if (this.unreadable)
      throw new ApiError(
        "本地凭据文件无法读取，请检查 .jwxt_credentials.json",
        "credentials_unreadable",
        500,
      );
    const temporary = this.file + "." + crypto.randomUUID() + ".tmp";
    try {
      writeFileSync(temporary, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      renameSync(temporary, this.file);
      this.data = next;
    } catch {
      rmSync(temporary, { force: true });
      throw new ApiError("无法保存账号或教务地址，请检查文件权限", "credentials_write_failed", 500);
    }
  }
}
