# Clicklore

Behaviour capture for web apps: which features users click, which they ignore, who they are, and
where they struggle (rage/dead clicks, errors after clicks, failed requests, slow responses, field
errors). Drop-in SDK for React, Next.js, Vue, Angular and plain HTML; compact ClickHouse storage;
Next.js dashboard. (Formerly "Zorvid".)

Read `docs/architecture.md` before changing capture, the wire protocol or storage.

## Layout

| Path | What |
|---|---|
| `packages/protocol` | Wire protocol, event types, element identity, dashboard API contract. Source-only. **Change with care: SDK, server and web all depend on it.** |
| `packages/browser` | Framework-agnostic SDK (zero deps). `src/capture/*` = one module per signal. |
| `packages/react` | `ClickloreProvider`, `useClicklore`, `@clicklore/react/next` (`<Clicklore>` with route templates), `@clicklore/react/react-router`. |
| `packages/vue`, `packages/angular` | Thin adapters (init, router templates, user sync). Adapters take `@clicklore/browser` as a peer and re-export it. |
| `packages/annotate` | Build-time `data-cl` annotation with stable element signatures (Vite/webpack/Rollup/esbuild/Rspack, Turbopack loader, `withClicklore` for Next, Vue nodeTransform). Consumed from `dist/` (runs inside Node config loaders), so build it before use. |
| `apps/server` | Fastify: ingest `/v1/b`, dashboard API `/api/*`, SDK bundle `/sdk/clicklore.js`. ClickHouse + Postgres (Drizzle). |
| `apps/web` | Next.js 16 dashboard (Tailwind 4, shadcn/ui). Brand tokens in `src/app/globals.css`, see `apps/web/DESIGN.md`. `/api`, `/v1`, `/sdk` and `/stream` are runtime proxies to the server (`CLICKLORE_API_URL`). |
| `apps/playground` | Vite React app with deliberately broken UI; `?key=cl_…` targets any project. |
| `e2e` | Playwright: real browser → ingest → ClickHouse → API assertions. |

## Commands

```bash
pnpm install
pnpm infra:up            # ClickHouse :7812 + Postgres :7543 via docker run (no compose needed); no auto-restart, rerun after a reboot
pnpm --filter @clicklore/server seed -- --events   # demo user + projects (+30 days synthetic data)
pnpm --filter @clicklore/server cli --help          # admin CLI: users, password reset, invites (dist/cli.js in the image)
pnpm dev                 # server :7001, dashboard :7002, playground :7003
pnpm build | typecheck | test | lint               # unit tests need no infra; build checks the SDK size budget
pnpm test:int            # server integration tests, needs infra:up
pnpm test:e2e            # Playwright, needs infra:up and `pnpm --filter @clicklore/e2e exec playwright install chromium`
pnpm clean               # remove build output and caches
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck, build and unit tests, then integration and
e2e against ClickHouse and Postgres service containers.

`infra:up` recreates a container whose settings are outdated (data volumes are kept); `infra:status`
shows drift, `infra:reset` deletes the data.

Env vars: `apps/server/.env.example` (server, including the optional AI key): `SIGNUP_MODE`
(`first-user` | `open` | `closed`), `MAX_PROJECTS_PER_WORKSPACE`, the three daily AI token budgets
(`AI_DAILY_TOKEN_LIMIT`, `AI_WORKSPACE_DAILY_TOKEN_LIMIT`, `AI_INSTANCE_DAILY_TOKEN_LIMIT`),
`RETENTION_DAYS` / `ROLLUP_RETENTION_DAYS`. `NODE_ENV=production` refuses built-in passwords,
placeholders and a localhost `WEB_ORIGIN`; the Docker stack (`compose.yaml`, root `.env.example`)
is described in `docs/self-hosting.md`. The dashboard reads `CLICKLORE_API_URL` at runtime
(default `http://localhost:7001`).

Demo login: `demo@clicklore.dev` / `clicklore-demo`. Fixed dev keys: `cl_dev_playground`, `cl_dev_bugbash`.

## Conventions

- TypeScript strict, ESM, `moduleResolution: Bundler`, extensionless relative imports. Internal
  packages export `src/*.ts` in the workspace and `dist` via `publishConfig` (except `annotate`,
  which always exports `dist`).
- Biome for lint + format (`pnpm lint:fix`). No `any`.
- ClickHouse: always bound parameters (`{name:Type}`), never string interpolation. Dashboards read
  rollup tables (`*_daily`, `project_hourly`, `sessions`); raw `events` only for trails, drill-downs
  and edge hours.
- Project-scoped API routes (`/api/projects/:id/...`) are registered inside the project scope in
  `apps/server/src/app.ts`; handlers read access with `accessOf(request)`, admin routes set
  `{ config: { minRole: 'admin' } }`. The server won't start if such a route is outside the scope.
- Workspace routes (`/api/workspaces/:workspaceId/...`, `apps/server/src/workspaces`) check
  membership in their handler (404 for non-members) and use `workspaces/rules.ts` for who may
  change whom. Access is per workspace: there are no per-project permissions. Invite tokens and
  passwords never go in URLs or argv.
- Postgres schema changes: edit `apps/server/src/db/schema.ts`, then
  `pnpm --filter @clicklore/server db:generate`. ClickHouse: a new numbered SQL file in
  `apps/server/src/clickhouse/migrations`.
- SDK: no runtime dependencies; input values only where the app opts in (`captureInputValues`,
  `data-cl-capture`) and never sensitive fields; redact text (`text.ts`) and paths (`routes.ts`);
  never throw into the host app (public API and handlers go through `safe.ts`); nothing is sent or stored
  before consent when `requireConsent` is set. The script-tag bundle has a 12 KB gzip budget,
  enforced by `pnpm --filter @clicklore/browser build` (currently ~11.9 KB, so new SDK code needs
  to pay for itself).
- New capture signal = new module in `packages/browser/src/capture`, a wire code in `protocol/wire.ts`,
  an enum value + rollup columns in a new ClickHouse migration, and an e2e assertion.
