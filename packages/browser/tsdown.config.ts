import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsdown';

// From package.json itself: `npm_package_version` is only set when the build runs as a script.
const pkg = readFileSync(new URL('./package.json', import.meta.url), 'utf8');
const { version } = JSON.parse(pkg) as { version: string };
const define = { __SDK_VERSION__: JSON.stringify(version) };

export default defineConfig([
  {
    entry: { index: 'src/index.ts' },
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    dts: true,
    clean: true,
    define,
  },
  {
    // Script-tag build: `<script src=".../clicklore.js" data-key="cl_...">` auto-initialises.
    entry: { clicklore: 'src/global.ts' },
    format: 'iife',
    globalName: 'clicklore',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    clean: false,
    outputOptions: { entryFileNames: '[name].js' },
    define,
  },
]);
