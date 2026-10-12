# @clicklore/angular

Functional Angular providers for Clicklore, with no decorated adapter classes. Successful router
navigations report templates such as `/projects/:id/settings` instead of visitor-specific paths.
The package re-exports the whole browser SDK (`track`, `identify`, `init`, `clicklore`, …), so apps
import from `@clicklore/angular` only and share one SDK instance.

Requires Angular 19 or newer (`provideClicklore()` uses `provideAppInitializer`) and
`@angular/router`.

```sh
pnpm add @clicklore/angular
```

`@clicklore/browser` is a peer dependency; npm 7+ and pnpm install it automatically.

Register the provider when bootstrapping your application:

```ts
import { inject } from '@angular/core';
import { provideClicklore } from '@clicklore/angular';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { AuthService } from './auth.service';
import { routes } from './routes';

const key = 'cl_…';
const host = 'https://ingest.example.com';

bootstrapApplication(App, {
  providers: [
    provideRouter(routes),
    provideClicklore({ projectKey: key, host, user: () => inject(AuthService).user }),
  ],
});
```

The browser SDK calls the project key `projectKey`. Route tracking defaults to `true`; pass
`trackRoutes: false` to leave routes to the SDK's heuristics. If no Router is provided, the SDK still
initializes. Initialization is a no-op on the server, and router subscriptions and the user effect
are removed when the application is destroyed.

`user` is a function called once in an injection context that returns a signal of
`{ id, traits? } | null`. Clicklore keeps the SDK in sync: a user is identified (again when traits
change), `null` after a user calls `reset()` (logout), and switching straight to another user resets
first so the two don't share an anonymous id or session. You can also call `identify()` and
`reset()` yourself.

`withHashLocation()` is not supported yet: the SDK keys pages on `location.pathname`, which hash
routing never changes, so route templates are not reported and a warning is logged in dev mode.

Inject the API in a component, service, or another Angular injection context:

```ts
import { inject } from '@angular/core';
import { CLICKLORE } from '@clicklore/angular';

const clicklore = inject(CLICKLORE);
clicklore.track('export-report', { format: 'csv' });
```

`CLICKLORE` provides the SDK's `clicklore` object (`track`, `identify`, `group`, `reset`,
`setRoute`, `optIn`, `optOut`, `flush`, `shutdown`, `getAnonymousId`, `getSessionId`) and is
available independently of `provideClicklore()`.

Component/source annotation is not available for Angular templates yet. Element identity falls back
to role, accessible label, and stable selector plus the component host tag. Use `data-track` for
explicit element names.

## Publishing

In this workspace `exports` point at `src/*.ts` and dependencies use the `workspace:` protocol.
The published exports live in `publishConfig`, which only pnpm applies, so publish with
`pnpm publish -r` from the repository root (`prepack` builds `dist`), never `npm publish`.
