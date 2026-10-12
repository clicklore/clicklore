import { createUnplugin, type UnpluginInstance } from 'unplugin';
import { type AnnotateOptions, isIncluded, resolveOptions } from './options';
import { annotateJsx } from './transform';

function cleanId(id: string): string {
  const query = id.indexOf('?');
  return query < 0 ? id : id.slice(0, query);
}

export const unplugin: UnpluginInstance<AnnotateOptions | undefined, false> = createUnplugin<
  AnnotateOptions | undefined,
  false
>((options = {}) => {
  const resolved = resolveOptions(options);
  return {
    name: 'clicklore-annotate',
    enforce: 'pre',
    transformInclude(id) {
      return isIncluded(cleanId(id), resolved);
    },
    transform(code, id) {
      return annotateJsx(code, cleanId(id), resolved);
    },
  };
});
