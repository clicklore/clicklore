import { defineConfig } from 'tsdown';

export default defineConfig({
  // The demo seed (`pnpm … seed`, run with tsx) stays out of the build and the release image;
  // the operator CLI (`node dist/cli.js`) ships in it.
  entry: ['src/main.ts', 'src/migrate.ts', 'src/cli.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  dts: false,
  sourcemap: true,
  // Workspace packages (@clicklore/*) are devDependencies and get bundled; real deps stay external.
  fixedExtension: false,
  // With flatten: false the leading `src` segment is replaced by `to`, keeping the layout that
  // `src/paths.ts` expects next to the bundle.
  copy: [
    { from: 'src/db/migrations', to: 'dist', flatten: false },
    { from: 'src/clickhouse/migrations', to: 'dist', flatten: false },
  ],
});
