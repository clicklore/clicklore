# @clicklore/vue

Vue 3 plugin for Clicklore. Vue Router is optional; when provided, successful navigations report
route templates such as `/projects/:id` instead of visitor-specific paths.

```sh
pnpm add @clicklore/vue @clicklore/browser
```

Register the plugin in your application entry point:

```ts
import { ClicklorePlugin } from '@clicklore/vue';
import { createApp } from 'vue';
import App from './App.vue';
import router from './router';

const key = 'cl_…';
const host = 'https://ingest.example.com';
const app = createApp(App);
app.use(router);
app.use(ClicklorePlugin, { projectKey: key, host, router });
app.mount('#app');
```

The browser SDK calls the project key `projectKey`. Omit `router` when using Vue without Vue Router.
Plugin installation is a no-op during server rendering.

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

`useClicklore()` exposes `track`, `identify`, `group`, `reset`, and `setRoute`, and works without the
plugin too. The same API is available as `$clicklore` in templates and on component instances.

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

The transform annotates interactive elements with `data-cl` containing the SFC component name and
source location. Pass `clickloreVue({ root: '/path/to/project' })` to choose the source path root.
