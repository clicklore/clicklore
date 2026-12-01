# @clicklore/react

React, Next.js and React Router bindings for Clicklore. The package re-exports the whole browser SDK
(`track`, `identify`, `init`, `clicklore`, …), so apps import from `@clicklore/react` only and share
one SDK instance.

```sh
npm install @clicklore/browser @clicklore/react
```

`@clicklore/browser` is a peer dependency. Use the same version for both Clicklore packages.
Requires React 18 or newer. The Next.js integration targets Next.js 16 or newer.

## React with Vite

Wrap the app in the provider in `src/main.tsx`. Replace the key and host with your project's
public key and the base URL of your Clicklore deployment.

```tsx
import { ClickloreProvider } from '@clicklore/react';
import { createRoot } from 'react-dom/client';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <ClickloreProvider projectKey="cl_…" host="https://ingest.example.com">
    <App />
  </ClickloreProvider>,
);
```

The provider initializes the SDK once on the client (config changes after the first render are
ignored). Pass `user={{ id: user.id, traits: { plan: user.plan } }}` to sync your signed-in user.
After identification, changing the prop to `null` resets the visitor identity. Switching users
also resets it before identifying the new user.

Use the API in components:

```tsx
import { useClicklore } from '@clicklore/react';

function ExportButton() {
  const { track } = useClicklore();
  return <button onClick={() => track('export-report', { format: 'csv' })}>Export</button>;
}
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

## Next.js App Router

```tsx
// app/layout.tsx
import { Clicklore } from '@clicklore/react/next';
import type { ReactNode } from 'react';

export default function RootLayout({ children }: { children: ReactNode }) {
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

For component and source annotations in Vite or Next.js, install `@clicklore/annotate` as a dev
dependency and apply its bundler plugin. See the [annotation setup](https://github.com/clicklore/clicklore/tree/main/packages/annotate#readme).

## Next.js Pages Router

Put `ClickloreProvider` in `pages/_app.tsx`. Automatic route templates from
`@clicklore/react/next` target the App Router. With the provider, Clicklore still captures page
views on pathname changes and guesses route templates. To supply the actual Pages Router template,
call `setRoute(router.pathname)` in a client effect after the router is ready and after navigation.
`withClicklore` can annotate JSX in both routers on Next.js 16+.

```tsx
import { ClickloreProvider } from '@clicklore/react';
import type { AppProps } from 'next/app';

export default function App({ Component, pageProps }: AppProps) {
  return (
    <ClickloreProvider projectKey="cl_…" host="https://ingest.example.com">
      <Component {...pageProps} />
    </ClickloreProvider>
  );
}
```

## Capture, privacy and hosting

The browser SDK collects page and session activity, clicks and impressions, form interactions,
errors, failed actions, slow interactions and copy signals by default. Field values require
`captureInputValues` or `data-cl-capture` on the field. Use `data-cl-mask` for sensitive element
text and values, or `data-cl-ignore` to skip the element's interactions.

Pass `requireConsent` to the provider or `<Clicklore>`, then call `optIn()` from your consent UI.
Use `optOut()` to withdraw consent or record a refusal. Pass a `sanitizeUrl` function to redact
app-specific path segments. In the App Router, define the function and pass it to `<Clicklore>`
in a client component.

Set `host` to your self-hosted base URL and include its origin in the app's CSP `connect-src`.
The SDK is part of your app's JavaScript and uses its `script-src` policy. See the
[browser SDK configuration and privacy controls](https://github.com/clicklore/clicklore/tree/main/packages/browser#configuration).

The root and `/route` entry points work with Node ESM and modern Node's `require(esm)`. The
`/next` entry point is for Next.js bundling. For Jest, use ESM support or transform these
packages along with your application dependencies.
