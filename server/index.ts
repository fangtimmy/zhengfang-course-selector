import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { createApi } from "./api";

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
  for (const file of ["swagger-ui.css", "swagger-ui-bundle.js"]) {
    const asset = Bun.file(Bun.resolveSync("swagger-ui-dist/" + file, import.meta.dir));
    app.get("/docs/" + file, () => new Response(asset));
  }
  app.get("/docs", (c) =>
    c.html(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="icon" href="data:,"><title>正方教务 API</title>
    <link rel="stylesheet" href="/docs/swagger-ui.css"><div id="api"></div>
    <script src="/docs/swagger-ui-bundle.js"></script>
    <script>SwaggerUIBundle({url:'/openapi.json',dom_id:'#api',validatorUrl:null,docExpansion:'list',filter:true})</script></html>`),
  );
  app.use("/*", serveStatic({ root: "./dist" }));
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
