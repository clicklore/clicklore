import { type AnnotateUnplugin, unplugin } from './unplugin';

export type { AnnotateOptions } from './options';
export { annotateJsx } from './transform';
export { unplugin };
export const rollup: AnnotateUnplugin['rollup'] = unplugin.rollup;
export const esbuild: AnnotateUnplugin['esbuild'] = unplugin.esbuild;
export const rspack: AnnotateUnplugin['rspack'] = unplugin.rspack;
