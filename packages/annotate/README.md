# @clicklore/annotate

Annotates interactive JSX and Vue elements at build time so Clicklore can identify clicks by
component and source location.

```sh
npm install -D @clicklore/annotate
```

Requires Node.js 20.19+ in the Node 20 line, or 22.12+. The config entry points support ESM and
modern Node's `require(esm)`.

## Vite with React

```ts
import clickloreAnnotate from '@clicklore/annotate/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [clickloreAnnotate(), react()],
});
```

## Next.js 16+ with Turbopack or webpack

Wrap your `next.config.ts` with `withClicklore`. Both App Router and Pages Router JSX are supported.

```ts
import { withClicklore } from '@clicklore/annotate/next';

export default withClicklore({ reactStrictMode: true });
```

The published package includes the loader. When developing in this repository, run
`pnpm --filter @clicklore/annotate build` before loading the Next.js config. Next.js can load
`withClicklore` from ESM configs and configs compiled to CommonJS.

The wrapper preserves existing hooks and rules and adds the annotation loader for `*.tsx`, `*.jsx`,
`*.js` and `*.mjs`. It leaves output as JSX/TSX for Next's SWC compiler. New Turbopack rules skip
foreign (`node_modules`) files. Existing rules get the loader appended without changing their
condition, so your own loaders keep running on the files they ran on. Existing conditional rule
collections get a separate annotation rule. `root`, `include` and `exclude` reach the loader as
JSON (patterns as source and flags), so they work with Turbopack too.

## Vue with Vite

Add `clickloreVue()` to the compiler's node transforms. Use Vue and `@vue/compiler-sfc` 3.4 or
newer so the template AST carries SFC source locations. Add `@vue/compiler-sfc` to the project's
dev dependencies if it isn't already installed.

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

For Nuxt with the Vite builder, pass the same node transform in the top-level
`vue.compilerOptions.nodeTransforms` array in `nuxt.config.ts`.

## webpack

In `webpack.config.mjs`:

```js
import clickloreAnnotate from '@clicklore/annotate/webpack';

export default {
  plugins: [clickloreAnnotate()],
};
```

Use your usual JSX/TypeScript compilation configuration alongside this plugin.
`@clicklore/annotate/loader` is also available as a CommonJS webpack-compatible loader.

## Rollup

In `rollup.config.mjs`, register annotation before your JSX compilation plugin:

```js
import { rollup as clickloreAnnotate } from '@clicklore/annotate';

export default {
  input: 'src/main.tsx',
  output: { file: 'dist/main.js', format: 'esm' },
  plugins: [clickloreAnnotate()],
};
```

## esbuild

```js
import { esbuild as clickloreAnnotate } from '@clicklore/annotate';
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  outfile: 'dist/main.js',
  plugins: [clickloreAnnotate()],
});
```

## Rspack

In `rspack.config.mjs`, keep your usual JSX/TypeScript rules and add the plugin:

```js
import { rspack as clickloreAnnotate } from '@clicklore/annotate';

export default {
  plugins: [clickloreAnnotate()],
};
```

The root also exports `unplugin`, `annotateJsx`, and the `AnnotateOptions` type. Angular templates
have no annotation transform. Angular apps can name elements explicitly with `data-track`.

The Vite entry point works with `skipLibCheck: false`. The root and webpack entry points expose
`unplugin` types, which reference optional bundler peers. If those entry points report missing
bundler declarations, set `skipLibCheck: true` in the config used to check your build configuration.

## Capture and privacy

Annotation adds build metadata to markup. The browser SDK performs capture and controls consent,
`sanitizeUrl`, masking and ignore attributes, and the ingest `host`. Configure CSP for that SDK
and host. See the [browser SDK setup](https://github.com/Lisovate/clicklore/tree/main/packages/browser#readme).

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
