import { mkdirSync, mkdtempDisposableSync } from "node:fs";
import { join } from "node:path";
import "../frontend/build";
import { swaggerFiles } from "./index";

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

// Hono's dynamic request access makes automatic trimming retain unused Bun APIs.
const compile: Bun.CompileBuildOptions = {
  aot: true,
  outfile: output,
  assets: [assets],
  autoloadDotenv: false,
  autoloadBunfig: false,
  functionSource: false,
  disallowCodeGenerationFromStrings: "strict" as const,
  trim: {
    remove: [
      "interpreter",
      "bundler",
      "test",
      "shell",
      "spawn",
      "native-code",
      "webassembly",
      "inspector",
      "profiler",
      "node-vm",
      "sqlite",
      "sql",
      "redis",
      "s3",
      "webview",
      "image",
      "archive",
      "html-rewriter",
      "websocket",
      "udp",
      "http3",
      "temporal",
      "markdown",
      "password",
      "cron",
    ],
  },
};
await Bun.build({
  target: "bun",
  entrypoints: ["server/index.ts", "server/schedule/worker.ts"],
  minify: true,
  naming: { entry: "[name].[ext]" },
  compile,
});
console.log(output, (Bun.file(output).size / 1e6).toFixed(2), "MB");
