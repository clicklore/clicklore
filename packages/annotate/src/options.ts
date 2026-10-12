export interface AnnotateOptions {
  root?: string;
  include?: RegExp;
  exclude?: RegExp;
}

export function resolveOptions(options: AnnotateOptions = {}): Required<AnnotateOptions> {
  return {
    root: options.root ?? process.cwd(),
    include: options.include ?? /\.[jt]sx$/,
    exclude: options.exclude ?? /node_modules|\.next|dist\//,
  };
}

function matches(pattern: RegExp, filename: string): boolean {
  const lastIndex = pattern.lastIndex;
  pattern.lastIndex = 0;
  const result = pattern.test(filename);
  pattern.lastIndex = lastIndex;
  return result;
}

export function isIncluded(filename: string, options: AnnotateOptions): boolean {
  const normalized = filename.replaceAll('\\', '/');
  return (
    matches(options.include ?? /\.[jt]sx$/, normalized) &&
    !matches(options.exclude ?? /node_modules|\.next|dist\//, normalized)
  );
}
