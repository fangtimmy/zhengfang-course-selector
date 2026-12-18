import { mkdirSync, mkdtempDisposableSync } from "node:fs";
import { join } from "node:path";
import "../frontend/build";
import { swaggerFiles } from "./index";

// Stable Bun 1.4.5 doesn't ship the experimental AOT compiler yet.
const compiler = "bun@1.4.5-canary.20261216.1";
const output = process.platform === "win32" ? "build/jwxt.exe" : "build/jwxt";
mkdirSync("build", { recursive: true });
using temp = mkdtempDisposableSync("build/compile-");
const assets = join(temp.path, "public");

async function embed(route: string, file: string) {
  const bytes = await Bun.file(file).bytes();
  await Bun.write(join(assets, route), Bun.gzipSync(bytes, { level: 9 }));
}

for (const name of new Bun.Glob("**/*").scanSync({ cwd: "dist", onlyFiles: true })) {
  await embed(name, join("dist", name));
}
for (const name of swaggerFiles) {
  await embed("docs/" + name, Bun.resolveSync("swagger-ui-dist/" + name, import.meta.dir));
}

const child = Bun.spawn(
  [
    process.execPath,
    "x",
    compiler,
    "compile",
    "--trim",
    "--no-compile-function-source",
    "--disallow-code-generation-from-strings=strict",
    "--minify",
    "--asset=" + assets,
    "--entry-naming=[name].[ext]",
    "server/index.ts",
    "server/schedule/worker.ts",
    "--outfile=" + output,
  ],
  { stdout: "inherit", stderr: "inherit" },
);
process.exitCode = await child.exited;
