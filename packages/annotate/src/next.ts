import { fileURLToPath } from 'node:url';
import type { AnnotateOptions } from './options';

interface LoaderItem {
  loader: string;
  options: { root: string };
}

type WebpackHook = (
  this: unknown,
  config: Record<string, unknown>,
  context: unknown,
) => Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mergeRule(existing: unknown, loader: LoaderItem): unknown {
  const condition = { not: 'foreign' };
  if (Array.isArray(existing)) {
    const shorthand = existing.every(
      (item) => typeof item === 'string' || (isRecord(item) && typeof item.loader === 'string'),
    );
    // Conditional rule collections need a separate rule so every file is annotated once.
    return shorthand
      ? { condition, loaders: [...existing, loader] }
      : [...existing, { condition, loaders: [loader] }];
  }
  const rule = isRecord(existing) ? existing : {};
  return {
    ...rule,
    condition: rule.condition === undefined ? condition : { all: [rule.condition, condition] },
    loaders: [...(Array.isArray(rule.loaders) ? rule.loaders : []), loader],
  };
}

/** Requires the built package: loader.cjs is emitted alongside this module in dist. */
export function withClicklore<T extends Record<string, unknown>>(
  nextConfig: T = {} as T,
  options: AnnotateOptions = {},
): T {
  const loader: LoaderItem = {
    loader: fileURLToPath(new URL('./loader.cjs', import.meta.url)),
    options: { root: options.root ?? process.cwd() },
  };
  const turbopack = isRecord(nextConfig.turbopack) ? nextConfig.turbopack : {};
  const rules = isRecord(turbopack.rules) ? turbopack.rules : {};
  const existingWebpack =
    typeof nextConfig.webpack === 'function' ? (nextConfig.webpack as WebpackHook) : undefined;

  return {
    ...nextConfig,
    turbopack: {
      ...turbopack,
      rules: {
        ...rules,
        '*.tsx': mergeRule(rules['*.tsx'], loader),
        '*.jsx': mergeRule(rules['*.jsx'], loader),
      },
    },
    webpack(this: unknown, config: Record<string, unknown>, context: unknown) {
      const out = existingWebpack ? existingWebpack.call(this, config, context) : config;
      const module = isRecord(out.module) ? out.module : {};
      out.module = {
        ...module,
        rules: [
          ...(Array.isArray(module.rules) ? module.rules : []),
          {
            test: /\.[jt]sx$/,
            exclude: /node_modules/,
            enforce: 'pre',
            use: [loader],
          },
        ],
      };
      return out;
    },
  } as T;
}
