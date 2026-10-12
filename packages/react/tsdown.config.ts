import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: { index: 'src/index.ts', next: 'src/next.tsx' },
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  dts: true,
  // Every module touches the browser; shared chunks lose the source directive, so add it to all files.
  banner: { js: "'use client';" },
  external: ['react', 'react/jsx-runtime', 'next', /^next\//, '@clicklore/browser'],
});
