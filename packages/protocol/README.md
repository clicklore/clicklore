# @clicklore/protocol

Private workspace package for the browser-to-ingest wire format, shared element identity and
dashboard API types. The five npm packages ship the protocol code they use in their build output.

## Wire compatibility fixtures

An SDK deployed in a customer's app can keep sending batches long after the server is upgraded.
The server unit test in [wire-compatibility.test.ts](../../apps/server/src/ingest/wire-compatibility.test.ts)
feeds the actual SDK request bodies into the ingest normalizer and checks that all rows are accepted.

When a change affects the SDK's wire output, capture a new set of batches from the built SDK.
Extend the browser scenario in
[capture-sdk-batches.mjs](../../apps/server/src/ingest/fixtures/capture-sdk-batches.mjs) to exercise
new signals and payload variants. It runs Chromium with intercepted requests and needs no ingest
server or database. From the repository root, with Playwright Chromium installed:

```sh
pnpm --filter @clicklore/browser build
pnpm --filter @clicklore/e2e exec node ../apps/server/src/ingest/fixtures/capture-sdk-batches.mjs \
  ../apps/server/src/ingest/fixtures/v1/web-0.2.0
pnpm --filter @clicklore/server exec vitest run src/ingest/wire-compatibility.test.ts
```

Replace `v1/web-0.2.0` with the wire version and SDK version being recorded. Use a new directory
for every set, adding a scenario suffix if the version already has fixtures. Commit the raw JSON
bodies as emitted. Once released, fixture files are immutable. Keep old batches in the test when
adding a set, and make the server accept them alongside the new ones.
