# Contributing to Clicklore

Use Node.js 24 (see `.nvmrc`), the pnpm version pinned in `package.json`, and Docker for the
local databases. From a fresh checkout:

```sh
pnpm install --frozen-lockfile
pnpm infra:up
pnpm --filter @clicklore/server seed -- --events
pnpm dev
```

The API runs on port 7001, the dashboard on 7002, and the playground on 7003. Sign in to the
dashboard with the local demo account `demo@clicklore.dev` / `clicklore-demo`. See
`apps/server/.env.example` for server configuration. The dashboard uses `CLICKLORE_API_URL`
at runtime and defaults to `http://localhost:7001`.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Unit tests run without databases. The build includes the script-tag SDK's 12 KiB gzip budget.
With the databases running, use `pnpm test:int` for server integration tests. For browser tests,
install Chromium with `pnpm --filter @clicklore/e2e exec playwright install chromium` and run
`pnpm test:e2e`. Use `pnpm infra:down` when finished with the local databases.

## Code conventions

- Use strict TypeScript, ESM, `moduleResolution: Bundler`, extensionless relative imports, and
  Biome (`pnpm lint:fix`). Give values explicit or inferred types instead of using `any`.
- Use bound ClickHouse parameters (`{name:Type}`). Read rollups for dashboard aggregates and
  raw events for trails, drill-downs and edge hours.
- Add project routes within the project scope in `apps/server/src/app.ts`. Read access with
  `accessOf(request)` and set `config.minRole: 'admin'` for admin handlers.
- Generate Postgres migrations from `apps/server/src/db/schema.ts` with
  `pnpm --filter @clicklore/server db:generate`. Add ClickHouse migrations as new numbered SQL
  files in `apps/server/src/clickhouse/migrations`.
- Keep the browser SDK free of runtime dependencies. Redact page text through `text.ts`, honor
  masking and ignore attributes, and only capture input values when enabled and safe for the
  field. With `requireConsent`, avoid sending or persisting data before opt-in.

## Adding a capture signal

Read [the architecture](docs/architecture.md) before changing capture, the wire format or storage.

1. Add the capture module in `packages/browser/src/capture` and register it in the client.
2. Add the event's wire code in `packages/protocol/src/wire.ts` and its event type mapping.
3. Teach ingest to normalize the event. Add its ClickHouse enum value and rollup columns in
   a new migration.
4. Add an end-to-end assertion and a new set of [SDK wire fixtures](packages/protocol/README.md)
   covering the change. Keep released fixture sets immutable.
5. Run the browser build to check the gzip budget.

## Package changes and releases

Run `pnpm changeset` for changes that affect a published package. Select the affected package or
packages, choose the semver bump, and describe the user-visible change. The release PR versions
browser, React, Vue, Angular and annotate together. Protocol stays private.

Use pnpm for packing because it resolves workspace ranges and applies the published export maps.
To inspect what consumers will receive:

```sh
pnpm -r --filter './packages/**' --filter '!@clicklore/protocol' pack --pack-destination /tmp
```

The release workflow runs from `main` when the repository has an `NPM_TOKEN` with publish rights.
Repository Actions settings must allow GitHub Actions to create pull requests. Changesets opens
the version PR and publishes merged versions with npm provenance.

Once the owner chooses a license, add its identifier as the top-level `license` field in each
public package's `package.json`. The Code of Conduct and CLA are open decisions.
