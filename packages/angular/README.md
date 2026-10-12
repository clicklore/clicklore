# @clicklore/angular

Functional Angular providers for Clicklore, with no decorated adapter classes. Successful router
navigations report templates such as `/projects/:id/settings` instead of visitor-specific paths.

Requires Angular 19 or newer (`provideClicklore()` uses `provideAppInitializer`).

```sh
pnpm add @clicklore/angular @clicklore/browser
```

Register the provider when bootstrapping your application:

```ts
import { provideClicklore } from '@clicklore/angular';
import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './routes';

const key = 'cl_…';
const host = 'https://ingest.example.com';

bootstrapApplication(App, {
  providers: [provideRouter(routes), provideClicklore({ projectKey: key, host })],
});
```

The browser SDK calls the project key `projectKey`. Route tracking defaults to `true`; pass
`trackRoutes: false` to disable it. If no Router is provided, the SDK still initializes. Initialization
is a no-op on the server, and router subscriptions are removed when the application is destroyed.

Inject the API in a component, service, or another Angular injection context:

```ts
import { inject } from '@angular/core';
import { CLICKLORE } from '@clicklore/angular';

const clicklore = inject(CLICKLORE);
clicklore.track('export-report', { format: 'csv' });
```

`CLICKLORE` exposes `track`, `identify`, `group`, `reset`, and `setRoute` and is available independently
of `provideClicklore()`.

Component/source annotation is not available for Angular templates yet. Element identity falls back
to role, accessible label, and stable selector plus the component host tag. Use `data-track` for
explicit element names.
