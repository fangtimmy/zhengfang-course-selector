# AGENTS.md

## Tooling
- Use Bun for all project commands and dependency changes. Keep `bun.lock` in sync.
- Run `bun install --frozen-lockfile`, `bun run build` and `bun run start`. The server binds to 127.0.0.1 on `JWXT_PORT` (default 8765).
- Run `bun run dev` for HMR on port 5173 with a proxy to `JWXT_API_ORIGIN`. Start the API separately.
- Run `bun run check` for strict TypeScript and a trial build. Run `bun test` for offline integration tests.

## App shape
- `server/index.ts` serves `dist/`, Swagger UI at `/docs`, the OpenAPI document at `/openapi.json` and Hono routes under `/api/v1`.
- `server/client/` handles JWXT requests and caches. `server/session.ts` keeps separate in-memory logins with one active account shared by the UI and API. `server/accounts.ts` persists saved credentials and the last successful address. Restarting requires a new login. The SSL setting applies to the active transport and address probes.
- `server/jobs.ts` owns queueing and cancellation. Event subscriptions read local state. Keep single-class submissions separate from bulk reads and scheduling in `server/schedule/`.
- Edit React TSX in `frontend/src/`. Share UI primitives through `components/ui/` and tokens through `styles/coss-theme.css`. Monaco is loaded locally on demand for the raw academic source.
- Keep `.jwxt_credentials.json`, HAR captures, caches, dependencies and generated assets out of commits. Use `tests/school.ts` for local smoke tests with synthetic data.
