# Self-hosting Clicklore

This guide runs Clicklore on one Linux machine with Docker: Caddy for HTTPS, the Clicklore server
and dashboard, ClickHouse for events and Postgres for accounts and settings. Everything is built
from this repository; there are no prebuilt images yet.

## Requirements

- A Linux host with Docker Engine and the Docker Compose plugin (`docker compose version`).
- **Memory**: 4 GB RAM is a comfortable minimum. ClickHouse is the largest consumer; 2 GB can work
  for low traffic with swap enabled, but expect slow queries and the occasional out-of-memory restart.
- **Disk**: 20 GB free to start. Events are stored compressed, but usage grows with traffic;
  watch `docker system df -v`.
- **CPU**: 2 cores. Building the images takes a few minutes and about 2 GB of memory.
- A DNS name (A/AAAA record) pointing at the host, and ports 80 and 443 reachable from the
  internet so Caddy can obtain a Let's Encrypt certificate.

## Five-minute install

```bash
git clone https://github.com/clicklore/clicklore.git
cd clicklore
cp .env.example .env
# edit .env:
#   DOMAIN=clicklore.example.com
#   POSTGRES_PASSWORD=<output of: openssl rand -hex 32>
#   CLICKHOUSE_PASSWORD=<output of: openssl rand -hex 32>
docker compose up -d --build
docker compose ps        # wait until every service is "healthy"
```

Then open `https://<DOMAIN>` and create the owner account (see [First user](#first-user)).

On Coolify, deploy `compose.coolify.yaml` instead: see [Coolify](#coolify).

Compose refuses to start while `DOMAIN` or either password is empty. The server itself refuses
to start in production with the development passwords (`clicklore`), placeholder values such as
`change-me`, or a `localhost` origin, and names the variable to fix in its log
(`docker compose logs server`).

Set the passwords **before the first start**: the databases store them when their volumes are
created. Use letters and digits only (the hex output above), because the Postgres password is
embedded in a connection URL.

### LAN or test installs without a public domain

Set `DOMAIN` to the machine's LAN IP address or a local hostname. Caddy then serves HTTPS with its
own local certificate authority instead of Let's Encrypt; browsers show a certificate warning until
you trust Caddy's root certificate (stored in the `caddy-data` volume). Plain HTTP is not supported
by the shipped stack, because the session cookie is `Secure`. Outside compose, a plain-HTTP install
must set `COOKIE_SECURE=false` explicitly; the server then logs a warning on every start.

## Topology

```
                      ┌──────────────────────── docker compose network ───────────────────────┐
browser ──https:443──►│ caddy ──/api/* /v1/* /sdk/*──────────► server :7001 ──► clickhouse :8123│
apps with the SDK ───►│       ──/stream/* (as /api/*)────────►  (Fastify)    ──► postgres :5432 │
                      │       ──everything else──► web :7002 ──/api (server-side calls)──┘      │
                      │                            (Next.js)                                     │
                      └──────────────────────────────────────────────────────────────────────────┘
```

- Only Caddy publishes ports (80 and 443). The server, the dashboard and both databases are
  reachable on the compose network only. Do not add `ports:` to them.
- Browser API traffic (`/api`, `/v1` ingest, `/sdk`, the `/stream` event streams) goes from Caddy
  straight to the server, not through Next.js. The server runs with `TRUST_PROXY=1`, so it takes
  the client IP from the single `X-Forwarded-For` value Caddy sets. By default Caddy trusts no
  proxy in front of it and overwrites any `X-Forwarded-For` a client sends, so clients cannot
  choose their IP. Per-IP limits (login and signup throttling, ingest rate limits) therefore
  apply per client. With Cloudflare, Coolify or another proxy in front of Caddy, see
  [Behind another proxy](#behind-another-proxy).
- The dashboard's own `/api`, `/v1`, `/sdk` and `/stream` routes still exist (development and
  installs without Caddy use them). They drop client-sent forwarding headers, so through that path
  the server sees the dashboard's IP for every browser and per-IP limits are shared by all users.
  If you replace Caddy with another proxy, route those four paths to the server directly, make it
  overwrite `X-Forwarded-For`, and set `TRUST_PROXY` to the number of proxies in front of the
  server (or their addresses). Leave `TRUST_CF_COUNTRY` off unless that proxy only accepts
  connections from Cloudflare or removes `CF-IPCountry` from client requests.
- Install snippets point at `https://<DOMAIN>` (the dashboard origin serves `/sdk/clicklore.js`
  and `/v1/b`). Set `CLICKLORE_PUBLIC_URL` only if browsers should reach Clicklore at another URL.

## Behind another proxy

The repository ships two Compose files, and neither they nor the `Caddyfile` need editing:
everything below is set in `.env` (or as environment variables in Coolify).

- `compose.yaml`: directly on a VPS. Caddy publishes ports 80 and 443 and gets the certificate
  for `DOMAIN`.
- `compose.coolify.yaml`: on [Coolify](#coolify). Caddy serves plain HTTP on port 80 inside the
  Docker network and Coolify's proxy terminates TLS.

Two settings decide whose word is taken for a visitor's IP address. Both default to the right
value for Caddy facing the internet directly:

- `CADDY_TRUSTED_PROXIES`: the proxies in front of **Caddy** whose `X-Forwarded-For` Caddy
  believes (addresses or CIDRs, space-separated). Empty trusts none.
- `TRUST_PROXY`: the proxies in front of the **server** whose `X-Forwarded-For` the server
  believes: a hop count, or a comma-separated list of addresses or CIDRs. The stack sets `1`,
  meaning Caddy. Caddy always hands the server exactly one address, so this stays `1` however
  many proxies are in front of Caddy.

Getting them wrong fails in one of two ways: trusting too much lets a client forge its IP and
dodge the per-IP limits (login and signup throttling, ingest rate limits); trusting too little
makes every visitor appear as the proxy, so they all share one limit.

| Setup | `CADDY_TRUSTED_PROXIES` | `TRUST_PROXY` | Also |
|---|---|---|---|
| Caddy on a VPS, DNS straight to it (default) | empty | `1` | Nothing. |
| Cloudflare (proxied DNS) → Caddy | [Cloudflare's ranges](https://www.cloudflare.com/ips/) | `1` | Firewall ports 80/443 to Cloudflare's ranges; TLS mode "Full (strict)"; optionally `TRUST_CF_COUNTRY=true` ([Countries](#countries)). |
| Coolify → Caddy | the subnet of the Docker network Coolify's proxy shares with the stack | `1` | Deploy `compose.coolify.yaml` ([Coolify](#coolify)). |
| Traefik / nginx / a load balancer → Caddy | that proxy's address or Docker subnet | `1` | `CADDY_SITE_ADDRESS=:80` ([Other proxies](#other-proxies-that-terminate-tls)). |
| Outer proxy → server directly, no Caddy | not used | hops in front of the server, or their addresses | Route `/api`, `/v1`, `/sdk` and `/stream` (as `/api`) yourself; see [Topology](#topology). |

### Coolify

Coolify puts its own proxy (Traefik) in front of every service and owns ports 80 and 443 on the
host, so Caddy can neither publish them nor obtain a certificate. `compose.coolify.yaml` is the
same stack as `compose.yaml` with that taken into account: the `caddy` service publishes no host
ports and serves plain HTTP on port 80 (`CADDY_SITE_ADDRESS=:80`).

1. Create a **Docker Compose** resource from this Git repository and set its Compose file to
   `/compose.coolify.yaml`.
2. Set the environment variables `DOMAIN` (the public hostname, without `https://`),
   `POSTGRES_PASSWORD` and `CLICKHOUSE_PASSWORD` (`openssl rand -hex 32` each). `DOMAIN` is still
   required: the server derives `WEB_ORIGIN=https://DOMAIN` from it and checks the `Origin` of
   dashboard requests against it. Every other variable in `.env.example` is optional.
3. Give the `caddy` service the domain `https://<DOMAIN>:80` (port 80 is the container port
   Coolify routes to) and no domain to any other service.
4. Set `CADDY_TRUSTED_PROXIES` to the subnet of the Docker network Coolify's proxy shares with
   the stack (`docker network inspect <network>`). Without it every visitor appears as the proxy
   and they all share one per-IP limit. `TRUST_PROXY` stays `1`.
5. Make sure the proxy passes `/stream/*` through unbuffered and uncompressed (server-sent
   events). Traefik does by default; do not attach a buffering or gzip middleware to the stack.

If Cloudflare is in front of Coolify as well, configure Coolify's proxy to trust Cloudflare's
ranges for forwarded headers, or Caddy receives Cloudflare's edge address as the visitor.

### Other proxies that terminate TLS

Behind your own Traefik, nginx or load balancer, keep `compose.yaml` and set
`CADDY_SITE_ADDRESS=:80` in `.env`, so Caddy serves plain HTTP and requests no certificate. Route
the outer proxy to Caddy's port 80 and set `CADDY_TRUSTED_PROXIES` to the proxy's address or
subnet. `compose.yaml` still publishes ports 80 and 443 on the host, so firewall them from the
internet, or use `compose.coolify.yaml`, which publishes none, when the proxy can reach the
`caddy` container over a Docker network. `DOMAIN` stays the public hostname, and the outer proxy
must pass `/stream/*` through unbuffered.

### Countries

The server can fill in a visitor's country from Cloudflare's `CF-IPCountry` header. This is off
by default (`TRUST_CF_COUNTRY=false`): the header is ignored and the country stays empty, because
without Cloudflare in front any client can send that header itself.

Behind Cloudflare, set `TRUST_CF_COUNTRY=true`, but only once a firewall lets nothing but
[Cloudflare's ranges](https://www.cloudflare.com/ips/) reach Caddy (on Coolify: reach Coolify's
proxy). Caddy passes the header on as it arrives, so a visitor who can connect directly could
otherwise claim any country. Even when on, the server reads the header only on requests that
reached it through a trusted proxy, never with `TRUST_PROXY=false`.

The server's first start after an upgrade can take a while when a ClickHouse migration rewrites
a lot of data. Compose gives it three minutes (`start_period: 180s`) before failed health checks
count; on platforms with their own health check (Coolify), allow the same.

## First user

With the default `SIGNUP_MODE=first-user`, signup is open only while the instance has no account:
the login page says "No account exists yet" and links to signup, and the first person to sign up
becomes the owner of a new workspace. Signup then closes for everyone, and the signup page explains
that. Concurrent signups on an empty instance are serialised, so only one can win.

Until that first signup, anyone who can reach the URL can claim the instance. Create the owner
account right after the first start, or keep the host firewalled until you have.

Other modes: `SIGNUP_MODE=open` lets anyone who can reach the site create an account (each gets
their own workspace), `SIGNUP_MODE=closed` refuses all signups. Change it in `.env` and run
`docker compose up -d`. In every mode, people can still join through an
[invite](#teammates-and-invites), and the operator can create accounts with the
[admin CLI](#admin-cli). With `closed`, create the first account with `user:create`.

## Teammates and invites

Projects belong to a workspace, and everyone in a workspace sees all of its projects (there are
no per-project permissions). Roles:

| Role | Can |
|---|---|
| `member` | View every project in the workspace: analytics, live view, assistant, install snippet and ingest key. |
| `admin` | Also change project settings (name, allowed origins, key rotation), create projects, invite people, change roles and remove members. |
| `owner` | Also make, demote and remove owners. A workspace always keeps at least one owner. |

To invite someone, an owner or admin opens **Settings → Team → Invite people**, picks a role
(`member` or `admin`), optionally an email address (then only an account with that address can
use the link) and an expiry (1, 7 or 30 days), and gets a one-time link like
`https://<DOMAIN>/invite#…`. Clicklore does not send email: send the link yourself. The link is
shown once; the server stores only a hash of it. Whoever opens it signs in, or creates an
account, and joins the workspace, even when `SIGNUP_MODE` is `first-user` or `closed`. Each link
works once, open links are listed under Team and can be revoked there, and expired ones stop
working on their own. Clicklore does not verify email addresses, so binding a link to an email
stops existing accounts with another address from using it, but not someone who has the link and
signs up with that address: treat every invite link as a secret.

Removing a member takes effect on their next request; an open live view is closed within 30
seconds. Removing or demoting an admin also revokes the invites they created. Members can leave
a workspace themselves (the last owner has to make someone else an owner first).

## Admin CLI

The server image includes an operator CLI. It uses the server's own configuration (the same
environment and production checks) and its own services, so it hashes and validates exactly
like the dashboard. It ignores `SIGNUP_MODE`: whoever can run it already controls the server.

```bash
docker compose exec server node dist/cli.js --help
docker compose exec server node dist/cli.js user:list
docker compose exec server node dist/cli.js user:create --email ada@example.com --name "Ada Lovelace"
docker compose exec server node dist/cli.js user:create --email bob@example.com --name Bob \
  --workspace <workspace id from user:list> --role member
docker compose exec server node dist/cli.js invite:create --workspace <workspace id> --role admin
docker compose exec server node dist/cli.js user:revoke-sessions --email ada@example.com
```

`user:create` without `--workspace` gives the account its own workspace and a first project, like
a signup; with `--workspace` it joins that workspace (`--role` `member`, `admin` or `owner`,
default `member`). `invite:create` prints a link like the dashboard's (`--email` and `--days`
are optional). `user:revoke-sessions` signs a user out everywhere.

Passwords are never accepted as command-line arguments. `user:create` and `user:reset-password`
generate a password and print it once, unless you pass `--password-stdin`; then they read it from
standard input (a hidden prompt on a terminal). Piped input needs `-T`:

```bash
printf '%s' "$NEW_PASSWORD" | docker compose exec -T server node dist/cli.js \
  user:reset-password --email ada@example.com --password-stdin
```

In development the same commands run with `pnpm --filter @clicklore/server cli <command>`.

### Forgotten password

There is no self-service reset (it would need email). The operator resets it:

```bash
docker compose exec server node dist/cli.js user:reset-password --email ada@example.com
```

It prints a new random password once and signs the user out of every session. Hand the password
over through a channel you trust; the user can change it under **Settings → Account**, which asks
for the current password and signs out their other sessions.

## Environment variables

### Stack (`.env` next to `compose.yaml`, or environment variables in Coolify)

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `DOMAIN` | yes | | Public hostname, without `https://`. Caddy's certificate (`compose.yaml`), `WEB_ORIGIN=https://DOMAIN` for the server. |
| `POSTGRES_PASSWORD` | yes | | Postgres password (`openssl rand -hex 32`). |
| `CLICKHOUSE_PASSWORD` | yes | | ClickHouse password (`openssl rand -hex 32`). |
| `SIGNUP_MODE` | | `first-user` | `first-user`, `open` or `closed`. |
| `MAX_PROJECTS_PER_WORKSPACE` | | `20` | Projects one workspace may hold. |
| `FIREWORKS_API_KEY` | | empty | Enables AI features. |
| `AI_DAILY_TOKEN_LIMIT` | | `2000000` | AI tokens per project per UTC day. |
| `AI_WORKSPACE_DAILY_TOKEN_LIMIT` | | `5000000` | AI tokens per workspace per UTC day. |
| `AI_INSTANCE_DAILY_TOKEN_LIMIT` | | `20000000` | AI tokens for the whole instance per UTC day. |
| `FIREWORKS_BASE_URL` / `AI_MODEL` | | Fireworks, DeepSeek V4.1 Flash | Provider endpoint and model for AI features. |
| `CLICKLORE_PUBLIC_URL` | | dashboard origin | Base URL shown in install snippets. |
| `LOG_LEVEL` | | `info` | Server log level. |
| `RETENTION_DAYS` | | `395` | Days raw events, sessions and per-person rows are kept; `0` keeps them forever. Applied on every start. Whole months are dropped, so data can stay up to a month longer. |
| `ROLLUP_RETENTION_DAYS` | | `0` (forever) | Days aggregate totals are kept; `0` or at least `RETENTION_DAYS`. |
| `TRUST_PROXY` | | `1` | Proxies in front of the server whose `X-Forwarded-For` it believes. `1` is Caddy; see [Behind another proxy](#behind-another-proxy). |
| `CADDY_TRUSTED_PROXIES` | | empty (none) | Proxies in front of Caddy whose `X-Forwarded-For` it believes, space-separated addresses or CIDRs. |
| `TRUST_CF_COUNTRY` | | `false` | `true` reads the visitor's country from Cloudflare's `CF-IPCountry`. Only with the origin firewalled to Cloudflare; see [Countries](#countries). |
| `CADDY_SITE_ADDRESS` | | `DOMAIN` (`compose.yaml`), `:80` (`compose.coolify.yaml`) | What Caddy serves. `:80` is plain HTTP behind a proxy that terminates TLS. |
| `COOKIE_SECURE` | | `true` | `false` only for a plain-HTTP install; the shipped stack serves HTTPS, so leave it. |
| `BACKGROUND_JOBS` | | `true` | `false` turns off background AI element classification. |

### Server (`apps/server`)

Compose sets these for you; they matter when running the server another way. With
`NODE_ENV=production` ("prod" below) the server refuses to start unless `CLICKHOUSE_PASSWORD`,
`DATABASE_URL` and `WEB_ORIGIN` are set to real values.

| Variable | Default | Meaning |
|---|---|---|
| `NODE_ENV` | | `production` turns on the startup checks and production defaults. |
| `PORT` / `HOST` | `7001` / `127.0.0.1` | Listen address (the image uses `0.0.0.0`). |
| `LOG_LEVEL` / `LOG_PRETTY` | `info` / `false` | Logging. |
| `CLICKHOUSE_URL` | `http://localhost:7812` | ClickHouse HTTP endpoint. |
| `CLICKHOUSE_USER` / `CLICKHOUSE_DB` | `clicklore` | ClickHouse user and database. |
| `CLICKHOUSE_PASSWORD` | `clicklore` (dev only) | Required in prod; no built-in or placeholder values. |
| `DATABASE_URL` | local dev database | Postgres URL. Required in prod, with a real password. |
| `WEB_ORIGIN` | `http://localhost:7002` (dev only) | Dashboard origin (CSRF check). Required in prod, not localhost. |
| `COOKIE_SECURE` | `true` in prod, `false` otherwise | Secure session cookie. `false` in prod is allowed for plain-HTTP LANs and logged as a warning; with an `http://` `WEB_ORIGIN` it is required. |
| `TRUST_PROXY` | `false` | Client IP source: `false` (socket), a hop count, or proxy IPs/CIDRs. `true` is rejected. Compose sets `1`. |
| `TRUST_CF_COUNTRY` | `false` | `true` reads the visitor's country from `CF-IPCountry`, and only on requests forwarded by a trusted proxy (`TRUST_PROXY`). See [Countries](#countries). |
| `SIGNUP_MODE` | `first-user` in prod, `open` otherwise | See [First user](#first-user). |
| `MAX_PROJECTS_PER_WORKSPACE` | `20` | Project limit per workspace. |
| `SDK_BUNDLE_PATH` | resolved from the workspace | SDK file served at `/sdk/clicklore.js` (the image sets it). |
| `BACKGROUND_JOBS` | `true` | AI element classification in this process. |
| `FIREWORKS_API_KEY` / `FIREWORKS_API_KEY_FILE` | | AI key, or a file containing it (e.g. a Docker secret). |
| `FIREWORKS_BASE_URL` / `AI_MODEL` | Fireworks, DeepSeek V4.1 Flash | Provider endpoint and model. |
| `AI_DAILY_TOKEN_LIMIT` | `2000000` | Per project per UTC day. |
| `AI_WORKSPACE_DAILY_TOKEN_LIMIT` | `5000000` | Per workspace per UTC day. |
| `AI_INSTANCE_DAILY_TOKEN_LIMIT` | `20000000` | Whole instance per UTC day. |
| `RETENTION_DAYS` | `395` | Days raw events, sessions and per-person rows are kept; `0` keeps them forever. Applied on every start. Whole months are dropped, so data can stay up to a month longer. |
| `ROLLUP_RETENTION_DAYS` | `0` (forever) | Days aggregate totals are kept; must be at least `RETENTION_DAYS`. |

`apps/server/.env.example` has the same list with comments.

### Dashboard (`apps/web`)

| Variable | Default | Meaning |
|---|---|---|
| `CLICKLORE_API_URL` | `http://localhost:7001` | Server URL as seen from the dashboard process (`http://server:7001` in compose). Read at runtime. |
| `CLICKLORE_PUBLIC_URL` | origin the browser used | Base URL in install snippets. Never set it to the internal API URL. |
| `PORT` | `7002` | Listen port of the dashboard container. |

## Upgrades

```bash
cd clicklore
# back up first (below)
git pull
docker compose up -d --build
```

The server applies Postgres and ClickHouse migrations when it starts, holding a lock so that only
one process migrates. Migrations only move forward: to go back to an older version, restore the
backup taken before the upgrade. Read the release notes before upgrading the pinned ClickHouse or
Postgres image tags in `compose.yaml`; a Postgres major version upgrade needs `pg_upgrade` or a
dump and restore.

## Backups

Back up **both databases together, from the same moment, and restore them together.** Project ids
are Postgres serial numbers and are also the tenant key of every ClickHouse row. Restoring only one
database (or two backups from different times) can attach old analytics to a different, newer
project, or leave events that no project owns.

The simplest consistent backup stops the stack briefly and copies both volumes:

```bash
cd clicklore
docker compose stop
for v in postgres-data clickhouse-data; do
  docker run --rm -v "clicklore_$v:/data:ro" -v "$PWD/backups:/backup" alpine \
    tar czf "/backup/$v-$(date +%F).tar.gz" -C /data .
done
docker compose start
```

Events sent while the server is stopped are retried by the SDK from the browser, so a short stop
loses little. Copy `backups/` and your `.env` off the machine.

To restore, on the same Clicklore version:

```bash
docker compose down
for v in postgres-data clickhouse-data; do
  docker volume rm "clicklore_$v"
  docker volume create "clicklore_$v"
  docker run --rm -v "clicklore_$v:/data" -v "$PWD/backups:/backup:ro" alpine \
    tar xzf "/backup/$v-2026-01-31.tar.gz" -C /data
done
docker compose up -d
```

The `.env` passwords must match the ones the backed-up databases were created with.

## AI features (optional)

AI is off unless the server has a key. It uses DeepSeek V4.1 Flash on
[Fireworks](https://fireworks.ai) with your own account: set `FIREWORKS_API_KEY` in `.env` and run
`docker compose up -d`. It powers the assistant, grouping of elements into feature areas and themes
of captured input values. Element classification runs in the background for active projects.

Spend is capped by three daily token budgets (input plus output tokens, reset at midnight UTC):
per project, per workspace and for the whole instance. A call needs room in all three. Each call
reserves its maximum size before it starts and is settled to its real usage afterwards, so
concurrent calls cannot overshoot a budget by more than one call. With the default instance budget
of 20 million tokens, the worst case at the prices recorded in `apps/server/src/ai/pricing.ts` is
about USD 4.40 a day if it were all input tokens and USD 13.20 if it were all output; typical use is
far below either. Lower `AI_INSTANCE_DAILY_TOKEN_LIMIT` for a
hard ceiling, and set a spending limit in your Fireworks account as well.

Prompts contain data from your projects (route names, element labels, feature areas, aggregated
counts and, for input themes, captured input values) and are sent to Fireworks.

## Not supported yet

- Several server instances. Live view, duplicate-batch detection and rate limits are per process;
  run one server container.
- Email delivery (invites are links you share; password resets go through the admin CLI).
- Per-project permissions: access is granted per workspace.
- Prebuilt images. Build from source with `docker compose up -d --build`.
- Scheduled backups and point-in-time recovery.
- Plain HTTP with the shipped stack (see the LAN section above).
