import { defineConfig } from 'tsdown';

const define = { __SDK_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0') };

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
