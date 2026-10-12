import { fileURLToPath } from 'node:url';
import { type AnnotateOptions, type LoaderOptions, toLoaderOptions } from './options';

interface LoaderItem {
  loader: string;
  options: LoaderOptions;
}

type WebpackHook = (
  this: unknown,
  config: Record<string, unknown>,
  context: unknown,
) => Record<string, unknown>;

/** Files Next compiles that can contain JSX; the loader applies `include`/`exclude` itself. */
const TURBOPACK_GLOBS = ['*.tsx', '*.jsx', '*.js', '*.mjs'];
const WEBPACK_TEST = /\.(?:[jt]sx|m?js)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Adds the loader to a Turbopack rule. A fresh rule skips foreign (node_modules) files; existing
 * rules keep their condition so the user's own loaders still run where they did.
 */
function mergeRule(existing: unknown, loader: LoaderItem): unknown {
  const fresh = { condition: { not: 'foreign' }, loaders: [loader] };
  if (Array.isArray(existing)) {
    const shorthand = existing.every(
      (item) => typeof item === 'string' || (isRecord(item) && typeof item.loader === 'string'),
    );
    // Conditional rule collections need a separate rule so every file is annotated once.
    return shorthand ? [...existing, loader] : [...existing, fresh];
  }
  if (!isRecord(existing)) return fresh;
  return {
    ...existing,
    loaders: [...(Array.isArray(existing.loaders) ? existing.loaders : []), loader],
  };
}

/** Requires the built package: loader.cjs is emitted alongside this module in dist. */
export function withClicklore<T extends Record<string, unknown>>(
  nextConfig: T = {} as T,
  options: AnnotateOptions = {},
): T {
  const loader: LoaderItem = {
    loader: fileURLToPath(new URL('./loader.cjs', import.meta.url)),
    options: toLoaderOptions(options),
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
        ...Object.fromEntries(
          TURBOPACK_GLOBS.map((glob) => [glob, mergeRule(rules[glob], loader)]),
        ),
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
            test: WEBPACK_TEST,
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
