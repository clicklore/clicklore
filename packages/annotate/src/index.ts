import { unplugin } from './unplugin';

export type { AnnotateOptions } from './options';
export { annotateJsx } from './transform';
export { unplugin };
export const rollup: typeof unplugin.rollup = unplugin.rollup;
export const esbuild: typeof unplugin.esbuild = unplugin.esbuild;
export const rspack: typeof unplugin.rspack = unplugin.rspack;
