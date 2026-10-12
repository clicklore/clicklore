import type { SourceMap } from 'magic-string';
import type { AnnotateOptions } from './options';
import { annotateJsx } from './transform';

interface LoaderContext {
  resourcePath: string;
  getOptions?: () => AnnotateOptions;
  callback: (error: Error | null, code: string, map?: SourceMap | object | string | null) => void;
}

export default function clickloreLoader(
  this: LoaderContext,
  source: string,
  map?: object | string | null,
): void {
  const out = annotateJsx(source, this.resourcePath, this.getOptions?.() ?? {});
  if (out) this.callback(null, out.code, out.map);
  else this.callback(null, source, map);
}
