import { readFileSync } from 'node:fs';
import { defineConfig } from 'tsdown';
import { LIMITS } from '../protocol/src/wire.ts';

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
    minify: {
      // These properties belong to the internal wire limits object, never application config.
      mangleProps: { include: new RegExp(`^(${Object.keys(LIMITS).join('|')})$`) },
    },
    clean: false,
    outputOptions: { entryFileNames: '[name].js' },
    define,
  },
]);
