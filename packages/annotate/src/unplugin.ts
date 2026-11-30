import { createUnplugin } from 'unplugin';
import { type AnnotateOptions, resolveOptions } from './options';
import { annotateJsx, JSX_HINT } from './transform';

/** Default include as a module id filter: Vite ids can carry a query (`view.tsx?import`). */
const JSX_ID = /\.(?:[jt]sx|m?js)(?:\?|$)/;
const NODE_MODULES = /[\\/]node_modules[\\/]/;

interface TransformFilter {
  code: RegExp;
  id?: { include?: RegExp; exclude?: RegExp };
}

function cleanId(id: string): string {
  const query = id.indexOf('?');
  return query < 0 ? id : id.slice(0, query);
}

/**
 * Coarse filter that Vite and Rolldown evaluate natively, before calling into JS. The handler
 * still applies `include`/`exclude` exactly (against root-relative paths, which the native filter
 * cannot do), so custom patterns only drop the matching default here.
 */
function preFilter(options: AnnotateOptions): TransformFilter {
  const filter: TransformFilter = { code: JSX_HINT };
  if (!options.include || !options.exclude) {
    filter.id = {
      ...(options.include ? {} : { include: JSX_ID }),
      ...(options.exclude ? {} : { exclude: NODE_MODULES }),
    };
  }
  return filter;
}

function createPlugin(options: AnnotateOptions = {}) {
  const resolved = resolveOptions(options);
  return {
    name: 'clicklore-annotate',
    enforce: 'pre' as const,
    transform: {
      filter: preFilter(options),
      handler(code: string, id: string) {
        return annotateJsx(code, cleanId(id), resolved);
      },
    },
  };
}

// Describe the adapters structurally so emitted declarations need only this package's types.
type PluginFactory<Plugin> = (options?: AnnotateOptions) => Plugin;

interface NamedPlugin {
  name: string;
  enforce?: 'pre' | 'post';
}

interface SetupPlugin extends NamedPlugin {
  setup(context: unknown): void | Promise<void>;
}

interface CompilerPlugin {
  apply(compiler: unknown): void;
}

export interface AnnotateUnplugin {
  rollup: PluginFactory<NamedPlugin>;
  vite: PluginFactory<NamedPlugin>;
  rolldown: PluginFactory<NamedPlugin>;
  webpack: PluginFactory<CompilerPlugin>;
  rspack: PluginFactory<CompilerPlugin>;
  esbuild: PluginFactory<SetupPlugin>;
  rsbuild: PluginFactory<SetupPlugin>;
  farm: PluginFactory<{ name: string; priority: number }>;
  unloader: PluginFactory<NamedPlugin>;
  bun: PluginFactory<SetupPlugin>;
  raw(options: AnnotateOptions | undefined, meta: unknown): ReturnType<typeof createPlugin>;
}

const instance = createUnplugin<AnnotateOptions | undefined, false>(createPlugin);
// `raw` returns the factory itself. Restore its specific return type after createUnplugin widens it.
export const unplugin: AnnotateUnplugin = instance as typeof instance &
  Pick<AnnotateUnplugin, 'raw'>;
