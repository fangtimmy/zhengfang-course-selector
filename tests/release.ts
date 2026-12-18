import assert from "node:assert/strict";
import { copyFileSync, mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixture } from "./school";

const name = process.platform === "win32" ? "jwxt.exe" : "jwxt";
const target = process.platform + "-" + process.arch;
assert.equal(target, Bun.argv[2], "Unexpected build platform");
using dir = mkdtempDisposableSync(join(tmpdir(), "jwxt-release-"));
const binary = join(dir.path, name);
copyFileSync(join("build", name), binary);
using school = fixture();
const app = Bun.spawn([binary], {
  cwd: dir.path,
  env: { ...process.env, JWXT_PORT: "0" },
  stdout: "pipe",
  stderr: "inherit",
});
const timeout = setTimeout(() => app.kill(), 30000);
try {
  const reader = app.stdout.getReader();
  let log = "";
  while (!log.includes("/docs")) {
    const { done, value } = await reader.read();
    assert(!done, "Executable exited during startup");
    log += new TextDecoder().decode(value);
  }
  const base = log.match(/http:\/\/127[.]0[.]0[.]1:\d+/)?.[0];
  assert(base, log);
  async function request(path: string, body?: object) {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 200, path);
    return response;
  }
  for (const file of new Bun.Glob("**/*").scanSync({ cwd: "dist", onlyFiles: true })) {
    const route = file === "index.html" ? "/" : "/" + file.replaceAll("\\", "/");
    const response = await request(route);
    assert.equal(Bun.hash(await response.bytes()), Bun.hash(await Bun.file(join("dist", file)).bytes()), file);
  }
  for (const path of ["/docs", "/docs/swagger-ui.css", "/docs/swagger-ui-bundle.js", "/openapi.json"]) {
    assert((await (await request(path)).bytes()).length > 0, path);
  }
  await request("/api/v1/login", { baseUrl: school.baseUrl, studentNumber: "demo", password: "dummy" });
  const course = { categoryId: 0, kchId: "M" };
  await request("/api/v1/courses/search", course);
  await request("/api/v1/schedule/candidates", { items: [course] });
  await request("/api/v1/schedule/load", {});
  const plan = await request("/api/v1/schedule/solve", {});
  assert.equal((await plan.json()).totalFamilies, 2);
  console.log(target, "embedded assets, login and scheduler passed");
} finally {
  clearTimeout(timeout);
  app.kill();
  await app.exited;
}
