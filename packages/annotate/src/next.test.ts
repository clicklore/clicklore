import type { NextConfig } from 'next';
import { describe, expect, it, vi } from 'vitest';
import { withClicklore } from './next';

function runWebpack(
  next: Record<string, unknown>,
  config: Record<string, unknown> = {},
  context: unknown = {},
): Record<string, unknown> {
  if (typeof next.webpack !== 'function') throw new Error('Expected a webpack hook');
  return next.webpack(config, context) as Record<string, unknown>;
}

const ours = (options: Record<string, unknown> = { root: process.cwd() }) => ({
  loader: expect.stringMatching(/\/loader\.cjs$/),
  options,
});
const fresh = (options?: Record<string, unknown>) => ({
  condition: { not: 'foreign' },
  loaders: [ours(options)],
});

describe('withClicklore', () => {
  it('adds fresh rules for every JSX-capable extension and keeps other settings', () => {
    const input = {
      reactStrictMode: true,
      turbopack: {
        resolveAlias: { old: 'new' },
        rules: { '*.css': { loaders: ['css-loader'] } },
      },
    };
    const out = withClicklore(input, { root: '/project' });
    expect(out.reactStrictMode).toBe(true);
    expect(out.turbopack.resolveAlias).toEqual(input.turbopack.resolveAlias);
    expect(out.turbopack.rules).toEqual({
      '*.css': input.turbopack.rules['*.css'],
      '*.tsx': fresh({ root: '/project' }),
      '*.jsx': fresh({ root: '/project' }),
      '*.js': fresh({ root: '/project' }),
      '*.mjs': fresh({ root: '/project' }),
    });
    expect(JSON.parse(JSON.stringify(out.turbopack))).toEqual(out.turbopack);
  });

  it('appends to existing rules without touching their condition or settings', () => {
    const existingRule = { loaders: ['existing-loader'], type: 'typescript' };
    const conditional = { condition: 'browser', loaders: ['browser-loader'] };
    const out = withClicklore({
      turbopack: { rules: { '*.tsx': existingRule, '*.jsx': conditional } },
    });
    expect(out.turbopack.rules['*.tsx']).toEqual({
      type: 'typescript',
      loaders: ['existing-loader', ours()],
    });
    expect(out.turbopack.rules['*.jsx']).toEqual({
      condition: 'browser',
      loaders: ['browser-loader', ours()],
    });
    expect(existingRule).toEqual({ loaders: ['existing-loader'], type: 'typescript' });
    expect(out.turbopack.rules['*.tsx']).not.toHaveProperty('as');
  });

  it('supports loader shorthand and conditional rule collections', () => {
    const conditional = { condition: 'browser', loaders: ['browser-loader'] };
    const out = withClicklore({
      turbopack: { rules: { '*.tsx': ['first-loader'], '*.jsx': [conditional] } },
    });
    expect(out.turbopack.rules['*.tsx']).toEqual(['first-loader', ours()]);
    expect(out.turbopack.rules['*.jsx']).toEqual([conditional, fresh()]);
  });

  it('passes include and exclude to the loader as JSON', () => {
    const out = withClicklore<{ turbopack?: { rules?: Record<string, unknown> } }>(
      {},
      { root: '/project', include: /^src\//i, exclude: /\.stories\./ },
    );
    const options = {
      root: '/project',
      include: { source: '^src\\/', flags: 'i' },
      exclude: { source: '\\.stories\\.', flags: '' },
    };
    expect(out.turbopack?.rules?.['*.tsx']).toEqual(fresh(options));
    expect(JSON.parse(JSON.stringify(out.turbopack))).toEqual(out.turbopack);
    expect(runWebpack(out)).toMatchObject({ module: { rules: [{ use: [{ options }] }] } });
  });

  it('wraps the existing webpack hook and uses the config it returns', () => {
    const context = { dev: true };
    const config = { target: 'web' };
    const existingWebpack = vi.fn((cfg: Record<string, unknown>, _ctx: unknown) => ({
      ...cfg,
      module: { rules: ['from-hook'], parser: { javascript: {} } },
    }));
    const next = withClicklore({ webpack: existingWebpack }, { root: '/project' });
    const out = runWebpack(next, config, context);
    expect(existingWebpack).toHaveBeenCalledExactlyOnceWith(config, context);
    expect(out).toMatchObject({
      target: 'web',
      module: {
        parser: { javascript: {} },
        rules: [
          'from-hook',
          {
            exclude: /node_modules/,
            enforce: 'pre',
            use: [ours({ root: '/project' })],
          },
        ],
      },
    });
  });

  it('runs the webpack loader on JavaScript files too', () => {
    const out = runWebpack(withClicklore());
    const module = out.module as { rules: Array<{ test: RegExp }> };
    const test = module.rules[0]?.test;
    for (const file of ['a.tsx', 'a.jsx', 'a.js', 'a.mjs'])
      expect(test?.test(file), file).toBe(true);
    for (const file of ['a.ts', 'a.css', 'a.cjs']) expect(test?.test(file), file).toBe(false);
  });

  it('creates webpack module rules when none exist', () => {
    const next = withClicklore();
    const out = runWebpack(next);
    expect(out).toMatchObject({
      module: {
        rules: [{ enforce: 'pre', use: [{ options: { root: process.cwd() } }] }],
      },
    });
  });

  it('accepts a NextConfig-annotated config and returns NextConfig', () => {
    // `NextConfig` is an interface without an index signature; this must typecheck as written in
    // a user's next.config.ts, without `satisfies NextConfig`.
    const nextConfig: NextConfig = { reactStrictMode: true, poweredByHeader: false };
    const out: NextConfig = withClicklore(nextConfig, { root: '/project' });
    expect(out.reactStrictMode).toBe(true);
    expect(out.poweredByHeader).toBe(false);
    expect(out.turbopack?.rules?.['*.tsx']).toEqual(fresh({ root: '/project' }));
    expect(runWebpack(out as Record<string, unknown>)).toMatchObject({
      module: { rules: [{ enforce: 'pre', use: [ours({ root: '/project' })] }] },
    });
  });

  it('keeps the existing hook receiver', () => {
    let receiver: unknown;
    const next = withClicklore({
      webpack(this: unknown, config: Record<string, unknown>) {
        receiver = this;
        return config;
      },
    });
    next.webpack({});
    expect(receiver).toBe(next);
  });
});
