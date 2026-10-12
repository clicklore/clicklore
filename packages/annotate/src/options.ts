import { relativeSource } from './heuristics';

export interface AnnotateOptions {
  /** Directory that source paths are relative to, in annotations and for `include`/`exclude`. */
  root?: string;
  /** Files to annotate, tested against the root-relative path with `/` separators. */
  include?: RegExp;
  /** Files to skip, tested against the root-relative path with `/` separators. */
  exclude?: RegExp;
}

/** Files that can contain JSX: `.tsx`, `.jsx`, and `.js`/`.mjs` (parsed as JSX). */
export const DEFAULT_INCLUDE = /\.(?:[jt]sx|m?js)$/;
/** Dependencies and build output inside the project (not a `dist` directory the project lives in). */
export const DEFAULT_EXCLUDE = /(?:^|\/)(?:node_modules|\.next|dist)\//;

export function resolveOptions(options: AnnotateOptions = {}): Required<AnnotateOptions> {
  return {
    root: options.root ?? process.cwd(),
    include: options.include ?? DEFAULT_INCLUDE,
    exclude: options.exclude ?? DEFAULT_EXCLUDE,
  };
}

function matches(pattern: RegExp, path: string): boolean {
  const lastIndex = pattern.lastIndex;
  pattern.lastIndex = 0;
  const result = pattern.test(path);
  pattern.lastIndex = lastIndex;
  return result;
}

export function isIncluded(filename: string, options: AnnotateOptions): boolean {
  const path = relativeSource(filename, options.root ?? process.cwd());
  return (
    matches(options.include ?? DEFAULT_INCLUDE, path) &&
    !matches(options.exclude ?? DEFAULT_EXCLUDE, path)
  );
}

interface SerializedPattern {
  source: string;
  flags: string;
}

/** Loader options must be plain JSON for Turbopack, so patterns travel as source and flags. */
export interface LoaderOptions {
  root: string;
  include?: SerializedPattern;
  exclude?: SerializedPattern;
}

function serialize(pattern: RegExp): SerializedPattern {
  return { source: pattern.source, flags: pattern.flags };
}

export function toLoaderOptions(options: AnnotateOptions): LoaderOptions {
  const out: LoaderOptions = { root: options.root ?? process.cwd() };
  if (options.include) out.include = serialize(options.include);
  if (options.exclude) out.exclude = serialize(options.exclude);
  return out;
}

function toPattern(value: unknown): RegExp | undefined {
  if (value instanceof RegExp) return value;
  if (typeof value !== 'object' || value === null) return undefined;
  const { source, flags } = value as Partial<SerializedPattern>;
  return typeof source === 'string' ? new RegExp(source, flags ?? '') : undefined;
}

/** Accepts both serialized patterns (Turbopack, `withClicklore`) and RegExps (plain webpack). */
export function fromLoaderOptions(options: Record<string, unknown> = {}): AnnotateOptions {
  const out: AnnotateOptions = {};
  if (typeof options.root === 'string') out.root = options.root;
  const include = toPattern(options.include);
  const exclude = toPattern(options.exclude);
  if (include) out.include = include;
  if (exclude) out.exclude = exclude;
  return out;
}
