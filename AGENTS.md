# Clicklore

Behaviour capture for web apps: which features users click, which they ignore, who they are, and
where they struggle (rage/dead clicks, errors after clicks, failed requests, slow responses, field
errors). Drop-in SDK for React, Next.js, Vue, Angular and plain HTML; compact ClickHouse storage;
Next.js dashboard. (Formerly "Zorvid"; the repository directory still has the old name.)

Read `docs/architecture.md` before changing capture, the wire protocol or storage.

## Layout

| Path | What |
|---|---|
| `packages/protocol` | Wire protocol, event types, element identity, dashboard API contract. Source-only. **Change with care: SDK, server and web all depend on it.** |
| `packages/browser` | Framework-agnostic SDK (zero deps). `src/capture/*` = one module per signal. |
| `packages/react` | `ClickloreProvider`, `useClicklore`, `@clicklore/react/next` (`<Clicklore>` with route templates). |
| `packages/vue`, `packages/angular` | Thin adapters (init + router templates). |
| `packages/annotate` | Build-time `data-cl` annotation (Vite/webpack/Rollup/esbuild/Rspack, Turbopack loader, `withClicklore` for Next, Vue nodeTransform). Consumed from `dist/` (runs inside Node config loaders) — build it before use. |
| `apps/server` | Fastify: ingest `/v1/b`, dashboard API `/api/*`, SDK bundle `/sdk/clicklore.js`. ClickHouse + Postgres (Drizzle). |
| `apps/web` | Next.js 16 dashboard (Tailwind 4, shadcn/ui). Brand tokens in `src/app/globals.css`, see `apps/web/DESIGN.md`. |
| `apps/playground` | Vite React app with deliberately broken UI; `?key=cl_…` targets any project. |
| `e2e` | Playwright: real browser → ingest → ClickHouse → API assertions. |

## Commands

```bash
pnpm install
pnpm infra:up            # ClickHouse :7812 + Postgres :7543 via docker run (no compose needed)
pnpm --filter @clicklore/server seed -- --events   # demo user + projects (+30 days synthetic data)
pnpm dev                 # server :7001, dashboard :7002, playground :7003
pnpm build | typecheck | test | lint
pnpm test:e2e            # needs infra:up
```

Demo login: `demo@clicklore.dev` / `clicklore-demo`. Fixed dev keys: `cl_dev_playground`, `cl_dev_bugbash`.

## Conventions

- TypeScript strict, ESM, `moduleResolution: Bundler`, extensionless relative imports. Internal
  packages export `src/*.ts` in the workspace and `dist` via `publishConfig` (except `annotate`,
  which always exports `dist`).
- Biome for lint + format (`pnpm lint:fix`). No `any`.
- ClickHouse: always bound parameters (`{name:Type}`), never string interpolation. Dashboards read
  rollup tables; raw `events` only for trails and drill-downs.
- Every project-scoped API route goes through the membership check.
- SDK: no runtime dependencies, never capture input values, redact text (`text.ts`), keep the
  script-tag bundle small (currently ~10 KB gzip) — check `pnpm --filter @clicklore/browser build` output.
- New capture signal = new module in `packages/browser/src/capture`, a wire code in `protocol/wire.ts`,
  an enum value + rollup columns in a new ClickHouse migration, and an e2e assertion.
