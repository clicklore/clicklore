# @clicklore/annotate

Annotates interactive JSX and Vue elements at build time so Clicklore can identify clicks by
component and source location.

Vite with React:

```ts
import clickloreAnnotate from '@clicklore/annotate/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [clickloreAnnotate(), react()],
});
```

Next.js (`next.config.ts`):

```ts
import { withClicklore } from '@clicklore/annotate/next';

export default withClicklore({ reactStrictMode: true });
```

Next.js requires the **built package** because its webpack and Turbopack integrations load
`dist/loader.cjs`. In this workspace, run `pnpm --filter @clicklore/annotate build` first.
The wrapper preserves existing hooks and rules, appends the annotation loader, and excludes foreign
Turbopack files. It leaves output as JSX/TSX for Next's SWC compiler. Existing conditional Turbopack
rule collections receive a separate annotation rule; object rules retain their settings and combine
their condition with the foreign-file exclusion. Loader options contain only the root string;
`include` and `exclude` regex options apply to the JSX transform and unplugin integrations.

Vue with `@vitejs/plugin-vue`:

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

webpack (`webpack.config.mjs`):

```js
import clickloreAnnotate from '@clicklore/annotate/webpack';

export default {
  plugins: [clickloreAnnotate()],
};
```

Use your usual JSX/TypeScript compilation configuration alongside this plugin. Rollup, esbuild, and
Rspack factories are also exported as `rollup`, `esbuild`, and `rspack` from `@clicklore/annotate`,
along with `unplugin`, `annotateJsx`, and the `AnnotateOptions` type. The built
`@clicklore/annotate/loader` entry can also be used directly as a webpack-compatible loader.

The rendered attribute format is `data-cl="[*]Component relative/file.tsx:LINE"`. The optional `*`
marks a recognized interaction handler, which React and Vue do not expose in the DOM. Locations use
one-based opening-tag lines and paths relative to `root` (default: `process.cwd()`). JSX component
names come from the nearest capitalized function, class, or function-valued variable, including
wrappers such as `memo`, `forwardRef`, and `observer`. Anonymous components fall back to the PascalCased
filename; Vue uses the SFC filename.

Intrinsic anchors, buttons, inputs, selects, textareas, summaries, forms, and options are annotated.
Other intrinsic elements qualify through interaction handlers, `href`, or a literal interactive
ARIA role. Components qualify through handlers, `href`/`to`, or a final name segment ending in
`Button`, `Link`, `NavLink`, `MenuItem`, `Item`, `Tab`, `Trigger`, `Checkbox`, `Switch`, `Radio`,
`Select`, `Input`, `Textarea`, `Toggle`, `Option`, `Chip`, or `Action` (including `Dialog.Trigger` and
Vue's `RouterLink`). Vue also recognizes bound navigation props and its `click`, `submit`, `change`,
`input`, and `keydown` event directives.

Fragments, structural React wrappers, context providers/consumers, document/metadata tags, and
existing `data-cl` annotations are skipped. JSX attributes are inserted before all props and spreads
so an annotation forwarded from a usage site can override one in the component definition. Generic
JSX type arguments remain attached to the tag. Vue preserves static and bound `data-cl` props.

Plain non-interactive divs, spans, and labels stay untouched to keep HTML smaller. This means a custom
component with an unrecognized name needs an explicit handler or navigation prop to qualify; props
hidden inside a spread cannot be inferred. JSX options default to `include: /\.[jt]sx$/` and
`exclude: /node_modules|\.next|dist\//`; you can override them and set `root` for stable paths.
