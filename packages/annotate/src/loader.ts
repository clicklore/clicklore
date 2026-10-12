import type { SourceMap } from 'magic-string';
import { fromLoaderOptions } from './options';
import { annotateJsx } from './transform';

interface LoaderContext {
  resourcePath: string;
  getOptions?: () => Record<string, unknown>;
  callback: (error: Error | null, code: string, map?: SourceMap | object | string | null) => void;
}

export default function clickloreLoader(
  this: LoaderContext,
  source: string,
  map?: object | string | null,
): void {
  const out = annotateJsx(source, this.resourcePath, fromLoaderOptions(this.getOptions?.()));
  if (out) this.callback(null, out.code, out.map);
  else this.callback(null, source, map);
}
