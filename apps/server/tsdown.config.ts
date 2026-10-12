import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/main.ts', 'src/migrate.ts', 'src/seed.ts'],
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
