# @clicklore/vue

Vue 3 plugin for Clicklore. Vue Router is optional; when provided, successful navigations report
route templates such as `/projects/:id` instead of visitor-specific paths. The package re-exports
the whole browser SDK (`track`, `identify`, `init`, `clicklore`, …), so apps import from
`@clicklore/vue` only and share one SDK instance.

```sh
npm install @clicklore/browser @clicklore/vue
```

`@clicklore/browser` is a peer dependency. Use the same version for both Clicklore packages.
The Vue adapter requires Vue 3.3 or newer.

## Vue with Vite

Register the plugin in `src/main.ts` with your public project key and the base URL of your
Clicklore deployment:

```ts
import { ClicklorePlugin } from '@clicklore/vue';
import { createApp } from 'vue';
import App from './App.vue';

const app = createApp(App);
app.use(ClicklorePlugin, { projectKey: 'cl_…', host: 'https://ingest.example.com' });
app.mount('#app');
```

If you already use Vue Router 4 or newer, call `app.use(router)` first and add `router` to the
Clicklore options. Omit it or set `trackRoutes: false` to use the SDK's path heuristics.
Vue Router is optional at runtime. The current declarations require `vue-router` when your
TypeScript project checks dependency declarations with `skipLibCheck: false`.
The plugin skips SSR and removes its router hook and user watcher at unmount in Vue 3.5+.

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

## Nuxt

Create `app/plugins/clicklore.client.ts` in Nuxt 4, or `plugins/clicklore.client.ts` in Nuxt 3.
Pass Nuxt's router if the app uses file-based routing. The `.client.ts` suffix loads the plugin
in the browser.

```ts
import { ClicklorePlugin } from '@clicklore/vue';

export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.vueApp.use(ClicklorePlugin, {
    projectKey: 'cl_…',
    host: 'https://ingest.example.com',
    router: useRouter(),
  });
});
```

## Capture, privacy and hosting

The SDK captures page and session activity, interactions and impressions, form use, errors and
failed actions, slow interactions, and copy signals. Field values are opt-in. Use `data-cl-mask`
to suppress element labels and field values, and `data-cl-ignore` to skip element interactions.

Add `requireConsent: true` to the plugin options to wait for consent and call `optIn()` or
`optOut()` from your consent UI. Pass `sanitizeUrl` to redact app-specific segments from recorded
page paths. Point `host` at your self-hosted base URL and allow its origin in CSP `connect-src`.
The bundled SDK uses your app's normal `script-src` policy. See the
[browser SDK configuration and privacy controls](https://github.com/Lisovate/clicklore/tree/main/packages/browser#configuration).
