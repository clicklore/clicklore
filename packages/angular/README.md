# @clicklore/angular

Functional Angular providers for Clicklore, with no decorated adapter classes. Successful router
navigations report templates such as `/projects/:id/settings` instead of visitor-specific paths.
The package re-exports the whole browser SDK (`track`, `identify`, `init`, `clicklore`, …), so apps
import from `@clicklore/angular` only and share one SDK instance.

Requires Angular 19 or newer (`provideClicklore()` uses `provideAppInitializer`) and
`@angular/router`.

```sh
npm install @clicklore/browser @clicklore/angular
```

`@clicklore/browser` is a peer dependency. Use the same version for both Clicklore packages.

Register the provider when bootstrapping your application:

```ts
import { provideClicklore } from '@clicklore/angular';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './routes';

bootstrapApplication(App, {
  providers: [
    provideRouter(routes),
    provideClicklore({ projectKey: 'cl_…', host: 'https://ingest.example.com' }),
  ],
});
```

Use your public project key and the base URL of your Clicklore deployment. Pass
`trackRoutes: false` to leave routes to the SDK's heuristics. If no Router is provided, the SDK still
initializes. Initialization is a no-op on the server, and router subscriptions and the user effect
are removed when the application is destroyed.

`user` is optional. Pass a function such as `() => inject(AuthService).user` that returns a signal of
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

## Capture, privacy and hosting

The SDK captures page and session activity, interactions and impressions, form use, errors and
failed actions, slow interactions, and copy signals. Field values are opt-in. Use `data-cl-mask`
to suppress element labels and field values, and `data-cl-ignore` to skip element interactions.

Add `requireConsent: true` to the provider options to wait for consent and call `optIn()` or
`optOut()` from your consent UI. Pass `sanitizeUrl` to redact app-specific segments from recorded
page paths. Point `host` at your self-hosted base URL and allow its origin in CSP `connect-src`.
The bundled SDK uses your app's normal `script-src` policy. See the
[browser SDK configuration and privacy controls](https://github.com/clicklore/clicklore/tree/main/packages/browser#configuration).
