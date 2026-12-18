import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { createApi } from "./api";

export const swaggerFiles = ["swagger-ui.css", "swagger-ui-bundle.js"];

export function createApp(runtime = createApi()) {
  const app = new Hono();
  app.use("/api/*", async (c, next) => {
    const origin = c.req.header("origin");
    if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
      return c.json({ error: "仅限本机访问" }, 403);
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.route("/api/v1", runtime.api);
  app.route("/api", runtime.api);
  app.get("/openapi.json", (c) => c.json(runtime.spec));
  app.get("/docs", (c) =>
    c.html(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="icon" href="data:,"><title>正方教务 API</title>
    <link rel="stylesheet" href="/docs/swagger-ui.css"><div id="api"></div>
    <script src="/docs/swagger-ui-bundle.js"></script>
    <script>SwaggerUIBundle({url:'/openapi.json',dom_id:'#api',validatorUrl:null,docExpansion:'list',filter:true})</script></html>`),
  );
  if (Bun.embeddedFiles.length) {
    for (const file of Bun.embeddedFiles) {
      const name = (file as File).name.replaceAll("\\", "/");
      const route = name.match(/(?:^|\/)public(\/.+)$/)?.[1];
      if (!route) continue;
      let asset: Blob | undefined;
      const serve = async () => {
        asset ??= new Blob([Bun.gunzipSync(await file.bytes())], { type: file.type });
        return new Response(asset);
      };
      app.get(route, serve);
      if (route === "/index.html") app.get("/", serve);
    }
  } else {
    for (const file of swaggerFiles) {
      const asset = Bun.file(Bun.resolveSync("swagger-ui-dist/" + file, import.meta.dir));
      app.get("/docs/" + file, () => new Response(asset));
    }
    app.use("/*", serveStatic({ root: "./dist" }));
  }
  return app;
}
if (import.meta.main) {
  const app = createApp();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: Number(Bun.env.JWXT_PORT || 8765),
    idleTimeout: 0,
    fetch: app.fetch,
  });
  console.log(`正方教务 · ${server.url} · API 文档 ${server.url}docs`);
}
