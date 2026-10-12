import { defineConfig } from 'tsdown';

const shared = {
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  dts: true,
} as const;

export default defineConfig([
  {
    ...shared,
    entry: { index: 'src/index.ts', next: 'src/next.tsx', 'react-router': 'src/react-router.tsx' },
    // Every module touches the browser; shared chunks lose the source directive, so add it to all files.
    banner: { js: "'use client';" },
  },
  {
    ...shared,
    // Pure helpers for server components and route handlers: no 'use client'.
    entry: { route: 'src/route.ts' },
    clean: false,
  },
]);
