# Clicklore architecture

Clicklore captures what users do in web apps (React, Next.js, Vue, Angular, plain HTML), stores it
compactly, and turns it into answers: which features are used, which are ignored, who uses them, and
where users struggle. Goals, in priority order: **capture quality → efficiency (cheap to run) → clear UI**.

## Components

```
browser app ──(@clicklore/browser + adapter + annotate)──► POST /v1/b ──► server ──► ClickHouse (events + rollups)
                                                                            │
dashboard (apps/web, Next.js) ──► /api/* (rewritten to server) ─────────────┴──► Postgres (users, projects, keys)
```

| Package | Role |
|---|---|
| `packages/protocol` | Wire types (`wire.ts`), event types (`events.ts`), element identity (`identity.ts`), dashboard API contract (`api.ts`). Source-only (no build), imported by everything. |
| `packages/browser` | Framework-agnostic SDK. Zero runtime deps. ESM + IIFE (`clicklore.js`, auto-init via `<script data-key>`). |
| `packages/react` | `<ClickloreProvider>`, `useClicklore()`, Next.js route templates (`@clicklore/react/next`). |
| `packages/vue` / `packages/angular` | Thin adapters: init + route templates from the router. |
| `packages/annotate` | Build-time transform adding `data-cl="[*]Component file:line"` to JSX/Vue elements. unplugin (Vite/webpack/Rollup/esbuild/Rspack) + Turbopack loader + `withClicklore()` for Next.js. |
| `apps/server` | Fastify: ingest (`/v1/b`), dashboard API (`/api`), serves the SDK bundle. ClickHouse + Postgres. |
| `apps/web` | Next.js 16 dashboard (App Router, Tailwind 4, shadcn/ui). |
| `apps/playground` | Vite React app with deliberately broken UI, used for development and e2e. |
| `e2e` | Playwright: real browser → ingest → ClickHouse → API → dashboard. |

## Ports (local)

| Service | Port |
|---|---|
| server (ingest + API) | 7001 |
| web (dashboard) | 7002 |
| playground | 7003 |
| ClickHouse HTTP / native | 7812 / 7900 |
| Postgres | 7543 |

`pnpm infra:up` starts ClickHouse + Postgres with plain `docker run` (no compose needed).

## Capture model

All four frameworks render to the DOM, so the SDK listens once on `document` in the **capture phase**
(sees events even if app code calls `stopPropagation`) and uses `composedPath()` for shadow DOM.

**Element identity** (see `protocol/src/identity.ts`), first match wins:
1. `data-track="export-csv"` – explicit name.
2. `data-cl` build annotation – `Component src/file.tsx:42`. Identity ignores the label so list items
   share one identity; label variants travel per event (`lb`).
3. Fallback – route template + kind + accessible label + stable selector (ids/name/data-testid/aria,
   never hashed classes).

The id is a 53-bit cyrb53 hash (base36). The full `ElementDef` is sent once per page load, the first
time an event references it; afterwards events carry only the id.

**Signals** (detected client-side so the server stays dumb and cheap):

| Signal | Rule |
|---|---|
| click | click on interactive element (or ancestor) |
| impressions | interactive elements ≥50% visible, deduped per page view, one `im` event per page view |
| rage_click | ≥3 clicks within 1s inside a 30px radius |
| dead_click | click on interactive element with no DOM mutation, navigation, request, focus change or new window within 1s |
| error_click | uncaught error within 1s after a click |
| failed_action | fetch/XHR ≥400 or network error that started within 2s after a click |
| slow_interaction | Event Timing entry ≥ 500ms (INP "poor"), attributed to its target |
| field_input / field_error | first input per field per page view; `invalid` event or `aria-invalid="true"` |
| field_value (opt-in) | committed value (change/blur, Enter in search boxes), deduped per field per page view; only with `captureInputValues: true` or `data-cl-capture` |
| form_submit / form_abandon | submit; leaving a page with typed-into fields and no submit |
| error | `error` / `unhandledrejection`, redacted, deduped per page view |
| quick_back | back navigation within 5s of arriving |
| copy | copy event, attributed to the element containing the selection |
| pageview / page_leave | SPA aware (history API); leave carries visible time and max scroll depth |
| session_start | first event of a session (30 min inactivity), referrer/utm/screen/lang/tz |

**Privacy defaults**: input values are not captured unless the app opts in (`captureInputValues`
or `data-cl-capture` per field); even then passwords, hidden/file inputs, payment (`cc-*`),
one-time codes and fields named like secrets are never captured. Labels, titles, messages and
captured values are redacted (emails, long numbers, uuids, tokens) and truncated; `data-cl-mask`
drops text and values, `data-cl-ignore` drops everything inside; IP addresses are never stored;
`optOut()` / `requireConsent` supported.

## Transport

Batches flush every 5s, at 50 events, or on `visibilitychange: hidden` / `pagehide`. Normal flushes
gzip with `CompressionStream` (`?z=1`) and `fetch(keepalive)`; unload flushes use `sendBeacon` with
plain JSON (must be synchronous). Body is `text/plain` → no CORS preflight. Failed sends retry with
backoff and persist to `localStorage` (bounded) so they survive reloads.

## Storage

- **ClickHouse** (`apps/server/src/clickhouse/migrations`): one narrow `events` table
  (LowCardinality, Delta/ZSTD codecs, sparse columns) + `elements` / `persons` dictionaries
  (ReplacingMergeTree) + rollups maintained by materialized views: `element_daily`, `page_daily`,
  `project_daily`, `person_daily`, `sessions`. Dashboards read rollups; raw events serve trails and drill-downs.
- **Postgres** (Drizzle): users, auth sessions, workspaces, memberships, projects (+ public ingest key,
  allowed origins).

## Server ingest pipeline

1. Resolve project by key (in-memory cache, 60s TTL) → check `Origin` against allowed origins.
2. Decompress (`z=1`), size-limit, parse, validate/normalise into ClickHouse rows (hand-written,
   allocation-light; bad events are dropped individually, malformed batches rejected with 400).
3. Clock skew correction: `serverNow - batch.at` applied to event timestamps.
4. Enrich: browser/os/device from User-Agent (small built-in parser), country from `cf-ipcountry`.
5. **Group commit**: rows go into a shared buffer flushed to ClickHouse every 200ms or 5k rows; each
   request awaits the flush that contains its rows, so a 204 means the data is stored. Insert failure → 503 → SDK retries.
6. Element defs and identify traits upsert into `elements` / `persons` (deduped in memory).

## Security

- Dashboard: httpOnly `SameSite=Lax` session cookie (random token, only its SHA-256 stored), scrypt
  password hashes, every project route checks workspace membership, all ClickHouse queries use bound
  parameters (`{name:Type}`), never string interpolation.
- Ingest keys are public by design (like any analytics key); origin allowlist + rate limiting per key.

## Real-time and AI

- **Live stream**: after a batch is stored, ingest publishes its events to an in-process hub; the
  dashboard subscribes over server-sent events (`/api/projects/:id/live/stream`, proxied through
  `apps/web/src/app/stream/[...path]` so nothing buffers it). Single instance today; multi-instance
  needs a fan-out bus (Redis/NATS) in front of the hub.
- **AI** (optional, `FIREWORKS_API_KEY`): DeepSeek V4.1 Flash on Fireworks, reasoning off,
  `x-session-affinity` for prompt-cache hits. Used for the assistant (tool calling over read-only,
  project-scoped query tools with validate-then-repair of arguments), feature-area classification
  of elements (background job, strict JSON schema) and grouping captured input values into themes.
  The model never writes SQL and never sees other projects; per-project daily token budget.

