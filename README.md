# Clicklore

**See what users actually do in your app.** Clicklore records which buttons, links and fields people
use, which features nobody touches, who your users are, and where they struggle (rage clicks, dead
clicks, errors after a click, failed requests, slow responses and form errors), with one drop-in SDK.

- **Framework-agnostic capture**: React, Next.js, Vue, Angular or a plain `<script>` tag.
- **Code-aware**: an optional build plugin tags elements with their component and source line, so
  "Save preferences" becomes `SettingsPage · src/pages/Settings.tsx:40`.
- **Usage, not just clicks**: impressions tell "nobody uses it" apart from "nobody sees it".
- **Private by default**: records what people type only where you opt in, and never passwords,
  payment fields or secrets; redacts emails/numbers/tokens, and ids/emails in page paths; never
  stores IPs; consent mode built in.
- **Cheap to run**: compact events, client-side signal detection, ClickHouse rollups.
- **Ask in plain English** (optional): an assistant answers questions like "who used export this
  week?" from your data, and AI groups elements into feature areas.

## Quick start (local)

Needs Docker, Node 24 (see `.nvmrc`; ≥22.12 works) and pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm infra:up                                        # ClickHouse + Postgres in Docker (again after a reboot)
pnpm build
pnpm --filter @clicklore/server seed -- --events     # demo account + sample data
pnpm dev                                             # API :7001 · dashboard :7002 · playground :7003
```

Open http://localhost:7002 and sign in with `demo@clicklore.dev` / `clicklore-demo`.

AI features are off until the server has a Fireworks API key (`FIREWORKS_API_KEY`, see
`apps/server/.env.example`).

## Self-hosting

One machine with Docker: Caddy (automatic HTTPS), the server, the dashboard, ClickHouse and
Postgres.

```bash
cp .env.example .env      # set DOMAIN and two generated passwords
docker compose up -d --build
```

On Coolify, deploy `compose.coolify.yaml` instead (see the self-hosting guide). Then open
`https://<DOMAIN>`; the first account you create becomes the owner and signup closes.
Invite teammates from Settings → Team (one-time links you share yourself; there is no email
sending), and use the admin CLI (`docker compose exec server node dist/cli.js --help`) to create
accounts or reset a forgotten password.
In production the server refuses to start with built-in or placeholder passwords or a localhost
dashboard origin. [docs/self-hosting.md](docs/self-hosting.md) covers requirements, every setting, upgrades,
backups (both databases together) and the optional AI features.

## Add it to an app

Script tag (any site):

```html
<script src="http://localhost:7001/sdk/clicklore.js" data-key="cl_…" defer></script>
```

React / Next.js:

```tsx
import { Clicklore } from '@clicklore/react/next'; // or ClickloreProvider from '@clicklore/react'

<Clicklore projectKey="cl_…" host="http://localhost:7001" user={user && { id: user.id, traits: { email: user.email } }}>
  {children}
</Clicklore>
```

React Router: `<ClickloreRoutes routes={routes} />` from `@clicklore/react/react-router` reports
route patterns. Vue: `app.use(ClicklorePlugin, { projectKey, host, router })`. Angular:
`provideClicklore({ projectKey, host })`. Each adapter re-exports the whole SDK API.

Component/source annotation: `withClicklore(nextConfig)` from `@clicklore/annotate/next`, or the
`clickloreAnnotate()` Vite plugin from `@clicklore/annotate/vite`. Package READMEs under
`packages/*` cover every option.

See [docs/architecture.md](docs/architecture.md) for how capture, transport and storage work.

## Licence

The server, dashboard and everything else in this repository are licensed under the
[GNU AGPL v3.0](LICENSE). The packages that run inside your app or build (`packages/browser`,
`react`, `vue`, `angular`, `annotate` and `protocol`) are licensed under the MIT licence; each has
its own `LICENSE` file. Installing the SDK does not place your application under the AGPL.
