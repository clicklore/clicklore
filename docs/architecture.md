# Clicklore architecture

Clicklore captures what users do in web apps (React, Next.js, Vue, Angular, plain HTML), stores it
compactly, and turns it into answers: which features are used, which are ignored, who uses them, and
where users struggle. Goals, in priority order: **capture quality → efficiency (cheap to run) → clear UI**.

## Components

```
browser app ──(@clicklore/browser + adapter + annotate)──► POST /v1/b ──► server ──► ClickHouse (events + rollups)
                                                                            │
dashboard (apps/web, Next.js) ──► /api/* (runtime proxy to server) ────────┴──► Postgres (users, projects, keys)
```

| Package | Role |
|---|---|
| `packages/protocol` | Wire types (`wire.ts`), event types (`events.ts`), element identity (`identity.ts`), dashboard API contract (`api.ts`). Source-only (no build), imported by everything. |
| `packages/browser` | Framework-agnostic SDK. Zero runtime deps. ESM + IIFE (`clicklore.js`, auto-init via `<script data-key>`). |
| `packages/react` | `<ClickloreProvider>`, `useClicklore()`, route templates for Next.js (`@clicklore/react/next`) and React Router (`@clicklore/react/react-router`). |
| `packages/vue` / `packages/angular` | Thin adapters: init, route templates from the router, optional user sync. |
| `packages/annotate` | Build-time transform adding `data-cl="[*]Component file:line #signature"` to JSX/Vue elements. unplugin (Vite/webpack/Rollup/esbuild/Rspack) + Turbopack loader + `withClicklore()` for Next.js. |
| `apps/server` | Fastify: ingest (`/v1/b`), dashboard API (`/api`), serves the SDK bundle. ClickHouse + Postgres. |
| `apps/web` | Next.js 16 dashboard (App Router, Tailwind 4, shadcn/ui). |
| `apps/playground` | Vite React app with deliberately broken UI, used for development and e2e. |
| `e2e` | Playwright: real browser → ingest → ClickHouse → API → dashboard. |

Adapters take `@clicklore/browser` as a peer dependency and re-export its whole API, so an app
always has exactly one SDK instance (a second copy on the page warns and stays inactive).

## Ports (local)

| Service | Port |
|---|---|
| server (ingest + API) | 7001 |
| web (dashboard) | 7002 |
| playground | 7003 |
| ClickHouse HTTP / native | 7812 / 7900 |
| Postgres | 7543 |

`pnpm infra:up` starts ClickHouse + Postgres with plain `docker run` (no compose needed). The
containers have no restart policy, so run it again after a reboot; `up` also recreates a container
whose settings (image, mounts, ports, env, log options) are outdated, keeping its data volume. The
ClickHouse config in `scripts/clickhouse` (also mounted by `compose.yaml`) logs at warning level,
keeps only `query_log` and `error_log` (7 days) of the system log tables and sizes memory, caches
and thread pools for a 4 GB machine.

## Capture model

All four frameworks render to the DOM, so the SDK listens once on `document` in the **capture phase**
(sees events even if app code calls `stopPropagation`) and uses `composedPath()` for shadow DOM.

**Element identity** (see `protocol/src/identity.ts`), first match wins:
1. `data-track="export-csv"` – explicit name.
2. `data-cl` build annotation – `Component src/file.tsx:42 #k3f9a`. Identity is file + component +
   signature + kind. The signature hashes the element's tag, attribute names, a few key attribute
   values and its handler source (plus an ordinal for exact duplicates), so editing code above an
   element keeps its id and its history; the line number is display-only. Identity ignores the
   label so list items share one identity; label variants travel per event (`lb`). Annotations
   without a signature (older builds) use `file:line` + kind.
3. Fallback – route template + kind + accessible label + stable selector (ids/name/data-testid/aria,
   never hashed classes).

The id is a 53-bit cyrb53 hash (base36). The full `ElementDef` is sent once per page load, the first
time an event references it; afterwards events carry only the id.

**Signals** (detected client-side so the server stays dumb and cheap):

| Signal | Rule |
|---|---|
| click | click on interactive element (or ancestor) |
| impressions | interactive elements ≥50% visible, each reported once per page view; sent at page end, or earlier when the tab is hidden (mobile tabs can be discarded without `pagehide`) |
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
| pageview / page_leave | SPA aware (history API); leave carries visible time and max scroll depth. A tab discarded in the background loses its `page_leave` (known gap) |
| session_start | first event of a session (30 min inactivity), referrer/utm/screen/lang/tz; a session that starts mid-page also gets a `pageview` |

**Privacy defaults**: input values are not captured unless the app opts in (`captureInputValues`
or `data-cl-capture` per field); even then passwords, hidden/file inputs, payment (`cc-*`),
one-time codes and fields named like secrets are never captured. Labels, titles, messages and
captured values are redacted (emails, long numbers, uuids, tokens) and truncated; `data-cl-mask`
drops text and values, `data-cl-ignore` drops everything inside; IP addresses are never stored.
Page paths are sent as templates: segments that look like ids (numbers, UUIDs, long hex, opaque or
prefixed ids), JWTs and email addresses (also percent-encoded) become `:id` (`routes.ts`), unless
the app's `sanitizeUrl` returns its own path. Query strings and hashes are never sent (only
`utm_*` parameters, on session start); the same templating applies to the external referrer's
path and to request paths in `failed_action`.

**Never throws**: the public API, capture listeners, page hooks and the fetch, XHR and history patches run
inside `safe()` (`packages/browser/src/safe.ts`), so an SDK failure is swallowed instead of
reaching the host app. If `init()` itself fails, it logs an error and the API stays inactive.

**Consent**: with `requireConsent`, nothing is sent and nothing is written to `localStorage` until
`optIn()`; ids and traits are held in memory. `optOut()` stops capture immediately (no final flush),
drops queued and stored batches and removes the stored ids.

## Transport

Batches flush 1s after the first event, then every 5s (every 500ms while someone watches the project
live, signalled by the `x-cl-live` response header), at 50 events, or on `visibilitychange: hidden` /
`pagehide`. Normal flushes gzip with `CompressionStream` (`?z=1`) and `fetch(keepalive)`; unload
flushes use `sendBeacon` with plain JSON (must be synchronous). Body is `text/plain` → no CORS
preflight. Each batch carries a random id (`i`) that stays the same across retries, so the server
can drop repeats. Failed sends retry with backoff from a `localStorage` store shared by all tabs
(read-merge-write, bounded), so they survive reloads without being sent twice. Delivery lives in
`packages/browser/src/delivery.ts`; the capture modules never send anything themselves.

## Storage

- **ClickHouse** (`apps/server/src/clickhouse/migrations`): one narrow `events` table
  (LowCardinality, Delta/ZSTD codecs, sparse columns) + `elements` / `persons` dictionaries
  (ReplacingMergeTree) + rollups maintained by materialized views: `element_daily`, `page_daily`,
  `project_daily`, `project_hourly`, `person_daily`, `sessions`. Dashboards read rollups; raw events
  serve trails and drill-downs (Overview KPIs read whole hours from `project_hourly` and only the
  partial edge hours from `events`). All dates are UTC (`session_timezone` is pinned).
- **Ranges**: presets (`24h`, `7d`, `30d`, `90d`) are rolling UTC windows ending now; explicit
  `from`/`to` dates cover whole UTC days, both included (at most 366 days). Responses return the
  window actually used as `range: { from, to }` (ISO timestamps, exclusive end). Rollup queries
  read complete days from the `*_daily` tables and rebuild only the partial edge days from `events`
  (`apps/server/src/queries/rollups.ts`).
- **Usage rate** of an element = people who clicked it / people who saw or clicked it (the merged
  `clickers` and `viewers` states of `element_daily`, so impressions form the denominator). An
  element counts as unused when that audience is non-empty and usage is below 5%.
- **Retention** (`apps/server/src/clickhouse/retention.ts`): `RETENTION_DAYS` (default 395, i.e.
  13 months) covers the raw data: `events`, `sessions` and `person_daily` (which holds user ids).
  `ROLLUP_RETENTION_DAYS` (default 0 = forever; otherwise at least `RETENTION_DAYS`) covers the
  anonymous rollups `element_daily`, `page_daily`, `project_daily` and `project_hourly`. Both become
  table TTLs, applied after the migrations on every start (server and `migrate` CLI) and altered
  only when they differ. The tables are partitioned by month with `ttl_only_drop_parts`
  (migration 0004), so data goes a whole part at a time once its newest row has expired: up to a
  month later than configured. The `elements` and `persons` dictionaries are not expired.
- **Postgres** (Drizzle): users, auth sessions, workspaces, memberships, invites, projects
  (+ public ingest key, allowed origins), and the AI tables: `ai_calls` (usage and budget), `assistant_threads` /
  `assistant_messages`, `element_insights` (feature areas), `input_themes` (cached themes).
- Migrations run at server start under a Postgres advisory lock, so several instances can start
  at once.

## Server ingest pipeline

1. Resolve project by key (in-memory cache, 60s TTL; 503 if Postgres is down) → check `Origin`
   against allowed origins. Rate limits per key and per IP; a batch costs 1 + events + element
   definitions + persons.
2. Decompress (`z=1`), size-limit, parse, validate/normalise into ClickHouse rows (hand-written,
   allocation-light; bad events are dropped individually, malformed batches rejected with 400).
3. Clock skew correction: `serverNow - batch.at` applied to event timestamps.
4. Enrich: browser/os/device from User-Agent (small built-in parser), country from `cf-ipcountry`
   (only with `TRUST_CF_COUNTRY=true`, on requests forwarded by a trusted proxy).
5. **Group commit**: rows go into a shared buffer flushed to ClickHouse every 200ms or 5k rows; each
   request awaits the flush that contains its rows, so a 204 means the data is stored. Insert failure → 503 → SDK retries.
   Inserts carry a server-side `max_execution_time`, so a timed-out insert is not left committing.
6. **Repeats**: the batch id (`i`) is remembered per project for 10 minutes; a repeat gets 204
   without being written (in-process, so per instance).
7. Element defs and identify traits upsert into `elements` / `persons` in the background. A
   definition is remembered as stored only once the write succeeds, so one dropped during an outage
   is written again the next time a browser sends it.

## Security

- Dashboard: httpOnly `SameSite=Lax` session cookie (random token, only its SHA-256 stored; the
  cookie lasts 400 days while the session itself expires after 30 days without use), scrypt
  password hashes, CSRF check on mutations (Origin + JSON content type), all ClickHouse queries use
  bound parameters (`{name:Type}`), never string interpolation.
- Tenancy: every `/api/projects/:id/...` route is registered inside one Fastify scope whose
  pre-handler checks membership (and `config.minRole`); the server refuses to start if such a route
  is registered anywhere else.
- Signup: `SIGNUP_MODE` decides who may create an account (each signup gets its own workspace).
  `first-user`, the default with `NODE_ENV=production`, accepts a signup only while the instance
  has no users, so the first person becomes the owner; `open`, the default otherwise, accepts
  anyone; `closed` accepts nobody. The authoritative check runs inside the signup transaction,
  under an advisory lock in `first-user` mode, so two visitors racing on an empty instance cannot
  both become owner. `GET /api/auth/signup` tells the dashboard whether signup is open.
  A signup that carries an invite token skips this check (the invite is the permission) and joins
  the invite's workspace instead of getting its own.
- Teams: workspace membership is the only access control. A member of a workspace opens every
  project in it with their workspace role; there are no per-project permissions. `member` reads
  everything (analytics, live view, assistant); `admin` also changes project settings, creates
  projects, invites and manages members; `owner` also makes, demotes and removes owners. Every
  project response carries the caller's `role`, so the dashboard hides what it would refuse.
  Membership changes run with the workspace row locked (`SELECT … FOR UPDATE`), so two concurrent
  changes cannot remove the last owner. Removing a member (or demoting an admin) also revokes the
  open invites they created, so a removed admin cannot come back through a link they made earlier.
  Access ends with the next request; an open live stream is cut at its next 30 s re-check; an
  assistant answer already streaming runs to its end (it is bounded by the tool-call limit), and
  the next question is refused.
- Invites (`workspaces/invites.ts`): an owner or admin creates a link for `admin` or `member`
  (never `owner`), valid 1-30 days (default 7), optionally bound to one email. Only the token's
  SHA-256 is stored; the link is `/invite#<token>`, so the token sits in the URL fragment (never
  sent to a server) and reaches the API only in request bodies, out of access logs. Accepting
  locks the invite row and marks it used in the same transaction that adds the membership, so of
  two concurrent accepts exactly one wins; a signup through an invite rolls the new account back
  when the claim fails. Invites are revocable; previews and accepts are rate-limited per IP.
  There is no email sending: the inviter shares the link. Email addresses are not verified, so
  an email-bound invite only keeps other existing accounts out; the link itself is the secret.
- Passwords: a signed-in user changes theirs with the current one (throttled like a login), which
  signs out their other sessions. Operators reset passwords with the admin CLI
  (`apps/server/src/cli.ts`, shipped in the image as `dist/cli.js`), which goes through the same
  services and validation as the API and generates passwords or reads them from stdin, never
  from arguments.
- The dashboard's `/stream` passthrough only forwards the two streaming endpoints and passes the
  browser's own `Origin`. Assistant answers render without images or off-site links, and the
  dashboard sends a CSP.
- Ingest keys are public by design (like any analytics key); origin allowlist + rate limiting per key.

## Deployment

With `NODE_ENV=production` the server refuses to start on development defaults: a missing,
built-in or placeholder `CLICKHOUSE_PASSWORD` or Postgres password in `DATABASE_URL`, a missing or
localhost `WEB_ORIGIN`, or a plain-http `WEB_ORIGIN` while cookies are Secure (`COOKIE_SECURE=false`
is accepted with a warning). `compose.yaml` runs the single-machine stack: Caddy (`Caddyfile`,
automatic HTTPS), the server and dashboard built from `docker/server.Dockerfile` and
`docker/web.Dockerfile`, ClickHouse and Postgres (`compose.coolify.yaml` is the same stack behind Coolify's proxy, with
Caddy on plain HTTP). Caddy sends `/api`, `/v1` and `/sdk` straight to
the server (one proxy hop, `TRUST_PROXY=1`) and `/stream` to it unbuffered; everything else goes to
the dashboard. See [self-hosting.md](self-hosting.md).

## Real-time and AI

- **Live stream**: after a batch is stored, ingest publishes its events to an in-process hub; the
  dashboard subscribes over server-sent events (`/api/projects/:id/live/stream`, proxied through
  `apps/web/src/app/stream/[...path]` so nothing buffers it). Presence frames carry the 200 most
  recent sessions plus a total, at most once a second. Access is re-checked every 30s, and open
  streams are ended on shutdown so deploys stay graceful. Single instance today; multi-instance
  needs a fan-out bus (Redis/NATS) in front of the hub.
- **AI** (optional, `FIREWORKS_API_KEY`): DeepSeek V4.1 Flash on Fireworks, reasoning off,
  `x-session-affinity` for prompt-cache hits. Used for the assistant (tool calling over read-only,
  project-scoped query tools with validate-then-repair of arguments), feature-area classification
  of elements (background job, strict JSON schema; set `BACKGROUND_JOBS=false` on all but one
  instance) and grouping captured input values into themes.
- **AI guardrails**: the model never writes SQL and never sees other projects (a test asserts every
  tool query is bound to the asking project). App-derived strings (routes, labels, areas, values)
  reach the prompt as JSON data, never as instructions. Three daily token budgets (UTC days) per
  project, workspace and instance (`AI_DAILY_TOKEN_LIMIT`, `AI_WORKSPACE_DAILY_TOKEN_LIMIT`,
  `AI_INSTANCE_DAILY_TOKEN_LIMIT`); every model call must fit all three. Before the call it
  reserves its prompt plus its full output allowance as a `pending` row in `ai_calls` (budget
  check and insert under one advisory lock), and afterwards the row is settled to the real usage,
  or to an estimate for failed and abandoned calls, so concurrent calls overshoot by at most one
  call. Each project brings its own allowance, so `MAX_PROJECTS_PER_WORKSPACE` (default 20) caps
  projects per workspace. At most 12 tool calls and 2 concurrent questions per user; tool queries get 10s and are cancelled when the user goes away. The
  classifier gives up on an element after 3 unusable answers and reclassifies it when its label
  changes. The theme cache keeps one row per field and range, refreshed at most every 10 minutes
  while values change.

