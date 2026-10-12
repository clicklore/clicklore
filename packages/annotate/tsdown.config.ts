import { defineConfig } from 'tsdown';

const deps = {
  neverBundle: ['oxc-parser', 'magic-string', 'unplugin', /^@vue\//],
  alwaysBundle: ['@clicklore/protocol'],
};

export default defineConfig([
  {
    entry: ['src/index.ts', 'src/vite.ts', 'src/webpack.ts', 'src/next.ts', 'src/vue.ts'],
    format: 'esm',
    platform: 'node',
    fixedExtension: false,
    dts: true,
    deps,
  },
  {
    entry: { loader: 'src/loader.ts' },
    format: 'cjs',
    platform: 'node',
    cjsDefault: true,
    dts: false,
    clean: false,
    deps,
  },
]);
