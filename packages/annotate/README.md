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

Next.js 16+ (`next.config.ts`):

```ts
import { withClicklore } from '@clicklore/annotate/next';

export default withClicklore({ reactStrictMode: true });
```

Next.js requires the **built package** because its webpack and Turbopack integrations load
`dist/loader.cjs`. In this workspace, run `pnpm --filter @clicklore/annotate build` first. Every
entry also loads with `require()` (Node 20.19+/22.12+), which is how Next loads a `next.config.ts`
compiled to CommonJS.

The wrapper preserves existing hooks and rules and adds the annotation loader for `*.tsx`, `*.jsx`,
`*.js` and `*.mjs`. It leaves output as JSX/TSX for Next's SWC compiler. New Turbopack rules skip
foreign (`node_modules`) files. Existing rules get the loader appended without changing their
condition, so your own loaders keep running on the files they ran on. Existing conditional rule
collections get a separate annotation rule. `root`, `include` and `exclude` reach the loader as
JSON (patterns as source and flags), so they work with Turbopack too.

Vue with `@vitejs/plugin-vue` (Vue 3.4+, whose template AST carries the SFC source locations that
plugin-vue reuses):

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

## Format and identity

The rendered attribute is `data-cl="[*]Component relative/file.tsx:LINE #signature"`. The optional
`*` marks a recognized interaction handler, which React and Vue do not expose in the DOM. Locations
use one-based opening-tag lines and paths relative to `root` (default: `process.cwd()`).

The line is for display only. Clicklore identifies an annotated element by file, component and
**signature**: a base36 hash of the element's structure, namely its tag or component name, its
sorted attribute names, and the source text (whitespace removed) of its event handlers (`onClick`,
`@click`, `v-model`) and key attributes (`key`, `id`, `name`, `type`, `role`, `value`, `href`,
`to`, `data-testid`). Line numbers, children, text content and other attribute values are left
out. So:

- moving code, or editing code above an element, keeps its id and history;
- renaming a handler, changing a link target or the tag gives a new id;
- list items rendered from one JSX node (or one `v-for`) share one id.

When elements of one component have the same structure, the first keeps the plain hash and later
ones (in source order) hash `structure#1`, `structure#2`…, so adding a duplicate below an element
doesn't change the element's id.

JSX component names come from the nearest capitalized function or class: declarations, named
expressions such as `forwardRef(function Input…)` or `memo(function SaveBar…)`, and variables
initialized with a function or class, including wrappers such as `memo`, `forwardRef`, and
`observer`. Anonymous components fall back to the PascalCased filename; Vue uses the SFC filename.

## What gets annotated

Intrinsic anchors, buttons, inputs, selects, textareas, summaries, forms, and options are annotated.
Other intrinsic elements qualify through interaction handlers, `href`, or a literal interactive
ARIA role. Lowercase JSX tags must be HTML or SVG elements or custom elements (`my-button`), so
non-DOM renderers such as react-three-fiber (`<mesh onClick>`) are left alone.

Components qualify through handlers, `href`/`to`, or a final name segment ending in `Button`, `Btn`,
`Link`, `NavLink`, `MenuItem`, `Item`, `Tab`, `Trigger`, `Checkbox`, `Switch`, `Radio`, `Select`,
`Input`, `Textarea`, `Toggle`, `Option`, `Chip`, or `Action` (including `Dialog.Trigger` and Vue's
`RouterLink`). Vue component tags are PascalCased first, so `<el-button>`, `<v-btn>` and
`<router-link>` qualify like `<ElButton>`, and `<theme-provider>` is skipped like `<ThemeProvider>`.

Interaction handlers come from one table for both frameworks: click, double click, mouse/pointer
down and up, touch start and end (all click targets, the `*`), plus key down and up, submit, change,
input, select, toggle, and the `CheckedChange`/`ValueChange` component callbacks. Vue also counts
`v-model`, `update:*` component events, and bound navigation props.

Fragments, structural React wrappers, context providers/consumers, document/metadata tags, and
existing `data-cl` annotations are skipped. JSX attributes are inserted before all props and spreads
so an annotation forwarded from a usage site can override one in the component definition. Generic
JSX type arguments remain attached to the tag. Vue preserves static and bound `data-cl` props.

Plain non-interactive divs, spans, and labels stay untouched to keep HTML smaller. This means a custom
component with an unrecognized name needs an explicit handler or navigation prop to qualify; props
hidden inside a spread cannot be inferred.

## Options

- `root`: directory that source paths are relative to (default: `process.cwd()`).
- `include`: files to annotate (default: `/\.(?:[jt]sx|m?js)$/`).
- `exclude`: files to skip (default: `/(?:^|\/)(?:node_modules|\.next|dist)\//`).

`include` and `exclude` are tested against the path relative to `root`, with `/` separators, so a
project that lives in a `dist` directory is still annotated. `.js` and `.mjs` files are parsed as
JSX, but only when they contain something that looks like a tag (`<a`, `<>`); other files are
skipped without parsing. Vite and Rolldown also pre-filter module ids and code natively before
calling the plugin.
