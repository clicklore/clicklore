import { createUnplugin, type TransformHookFilter, type UnpluginInstance } from 'unplugin';
import { type AnnotateOptions, resolveOptions } from './options';
import { annotateJsx, JSX_HINT } from './transform';

/** Default include as a module id filter: Vite ids can carry a query (`view.tsx?import`). */
const JSX_ID = /\.(?:[jt]sx|m?js)(?:\?|$)/;
const NODE_MODULES = /[\\/]node_modules[\\/]/;

function cleanId(id: string): string {
  const query = id.indexOf('?');
  return query < 0 ? id : id.slice(0, query);
}

/**
 * Coarse filter that Vite and Rolldown evaluate natively, before calling into JS. The handler
 * still applies `include`/`exclude` exactly (against root-relative paths, which the native filter
 * cannot do), so custom patterns only drop the matching default here.
 */
function preFilter(options: AnnotateOptions): TransformHookFilter {
  const filter: TransformHookFilter = { code: JSX_HINT };
  if (!options.include || !options.exclude) {
    filter.id = {
      ...(options.include ? {} : { include: JSX_ID }),
      ...(options.exclude ? {} : { exclude: NODE_MODULES }),
    };
  }
  return filter;
}

export const unplugin: UnpluginInstance<AnnotateOptions | undefined, false> = createUnplugin<
  AnnotateOptions | undefined,
  false
>((options = {}) => {
  const resolved = resolveOptions(options);
  return {
    name: 'clicklore-annotate',
    enforce: 'pre',
    transform: {
      filter: preFilter(options),
      handler(code, id) {
        return annotateJsx(code, cleanId(id), resolved);
      },
    },
  };
});
