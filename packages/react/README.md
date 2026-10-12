# @clicklore/react

React, Next.js and React Router bindings for Clicklore. The package re-exports the whole browser SDK
(`track`, `identify`, `init`, `clicklore`, …), so apps import from `@clicklore/react` only and share
one SDK instance.

```sh
pnpm add @clicklore/react
```

`@clicklore/browser` is a peer dependency; npm 7+ and pnpm install it automatically. Requires React
18 or newer.

## React

Wrap the app in the provider:

```tsx
import { ClickloreProvider } from '@clicklore/react';

<ClickloreProvider
  projectKey="cl_…"
  host="https://ingest.example.com"
  user={user && { id: user.id, traits: { email: user.email, plan: user.plan } }}
>
  <App />
</ClickloreProvider>;
```

The provider initializes the SDK once on the client (config changes after the first render are
ignored) and keeps the user in sync: a user is identified, traits are compared by value so inline
objects don't re-identify on every render, `null` after a user calls `reset()` (logout), and
switching straight to another user resets first so the two don't share an anonymous id or session.

Use the API in components:

```tsx
import { useClicklore } from '@clicklore/react';

const { track } = useClicklore();
track('export-report', { format: 'csv' });
```

`useClicklore()` returns the SDK's `clicklore` object (`track`, `identify`, `group`, `reset`,
`setRoute`, `optIn`, `optOut`, `flush`, `shutdown`, `getAnonymousId`, `getSessionId`). Calls made
before the provider initializes are queued and replayed.

## React Router

Route patterns (`/projects/:id`) group pages better than the SDK's path heuristics. With
`<BrowserRouter>`, use `ClickloreRoutes` as a drop-in for `<Routes>`:

```tsx
import { ClickloreRoutes } from '@clicklore/react/react-router';
import { Route } from 'react-router';

<ClickloreRoutes>
  <Route path="/" element={<Home />} />
  <Route path="/projects/:id" element={<Project />} />
</ClickloreRoutes>;
```

With a data router (`createBrowserRouter`), call `useClickloreRoutes(routes)` with the same route
config in a component that stays mounted, such as the root route's layout. Both report the router
basename as part of the template. Requires React Router 6.4 or newer (an optional peer dependency).
Hash routing (`<HashRouter>`, `createHashRouter`) is not supported yet: the SDK keys pages on
`location.pathname`, so templates are not reported and a warning is logged once in development.
Descendant `<Routes>` inside a splat route report the parent's pattern (`/projects/*`).

## Next.js (App Router)

```tsx
// app/layout.tsx
import { Clicklore } from '@clicklore/react/next';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Clicklore projectKey="cl_…" host="https://ingest.example.com">
          {children}
        </Clicklore>
      </body>
    </html>
  );
}
```

`<Clicklore>` is `ClickloreProvider` plus `ClickloreNextRoutes`, which reports templates such as
`/projects/[id]` for every navigation. Pass `trackRoutes={false}` to leave routes to the SDK's
heuristics. `templateFromParams(pathname, params)` is also available from
`@clicklore/react/route`, an entry without `'use client'` that server components and route
handlers can call.

For component and source annotations, add [`@clicklore/annotate`](../annotate/README.md).

## Publishing

In this workspace `exports` point at `src/*.ts` and dependencies use the `workspace:` protocol.
The published exports live in `publishConfig`, which only pnpm applies, so publish with
`pnpm publish -r` from the repository root (`prepack` builds `dist`), never `npm publish`.
