# @clicklore/vue

Vue 3 plugin for Clicklore. Vue Router is optional; when provided, successful navigations report
route templates such as `/projects/:id` instead of visitor-specific paths. The package re-exports
the whole browser SDK (`track`, `identify`, `init`, `clicklore`, …), so apps import from
`@clicklore/vue` only and share one SDK instance.

```sh
pnpm add @clicklore/vue
```

`@clicklore/browser` is a peer dependency; npm 7+ and pnpm install it automatically.

Register the plugin in your application entry point:

```ts
import { ClicklorePlugin } from '@clicklore/vue';
import { createApp } from 'vue';
import App from './App.vue';
import { currentUser } from './auth';
import router from './router';

const key = 'cl_…';
const host = 'https://ingest.example.com';
const app = createApp(App);
app.use(router);
app.use(ClicklorePlugin, { projectKey: key, host, router, user: currentUser });
app.mount('#app');
```

The browser SDK calls the project key `projectKey`. Omit `router` when using Vue without Vue Router,
or pass `trackRoutes: false` to leave routes to the SDK's heuristics. Plugin installation is a no-op
during server rendering, and the router hook and user watcher are removed when the app unmounts
(Vue 3.5+).

`user` takes a ref, computed or getter of `{ id, traits? } | null` and keeps the SDK in sync: a
user is identified (again when traits change), `null` after a user calls `reset()` (logout), and
switching straight to another user resets first so the two don't share an anonymous id or session.
You can also call `identify()` and `reset()` yourself.

Hash history (`createWebHashHistory()`) is not supported yet: the SDK keys pages on
`location.pathname`, which hash routing never changes, so route templates are not reported and a
warning is logged in development.

Use the API in component setup:

```vue
<script setup lang="ts">
import { useClicklore } from '@clicklore/vue';

const clicklore = useClicklore();

function exportReport() {
  clicklore.track('export-report', { format: 'csv' });
}
</script>

<template>
  <button @click="exportReport">Export report</button>
</template>
```

`useClicklore()` returns the SDK's `clicklore` object (`track`, `identify`, `group`, `reset`,
`setRoute`, `optIn`, `optOut`, `flush`, `shutdown`, `getAnonymousId`, `getSessionId`) and works
without the plugin too. The same object is available as `$clicklore` in templates and on component
instances.

For component and source annotations, install the build-time transform:

```sh
pnpm add -D @clicklore/annotate
```

Add its node transform to `@vitejs/plugin-vue` in `vite.config.ts`:

```ts
import { clickloreVue } from '@clicklore/annotate/vue';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    vue({
      template: { compilerOptions: { nodeTransforms: [clickloreVue()] } },
    }),
  ],
});
```

The transform annotates interactive elements with `data-cl` containing the SFC component name,
source location and a structural signature. It needs Vue 3.4+. Pass
`clickloreVue({ root: '/path/to/project' })` to choose the source path root.

## Publishing

In this workspace `exports` point at `src/*.ts` and dependencies use the `workspace:` protocol.
The published exports live in `publishConfig`, which only pnpm applies, so publish with
`pnpm publish -r` from the repository root (`prepack` builds `dist`), never `npm publish`.
