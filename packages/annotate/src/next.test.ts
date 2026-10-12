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

describe('withClicklore', () => {
  it('merges Turbopack loaders and keeps other settings', () => {
    const existingRule = { loaders: ['existing-loader'], type: 'typescript' };
    const input = {
      reactStrictMode: true,
      turbopack: {
        resolveAlias: { old: 'new' },
        rules: { '*.tsx': existingRule, '*.css': { loaders: ['css-loader'] } },
      },
    };
    const out = withClicklore(input, { root: '/project', include: /custom/, exclude: /ignored/ });
    expect(out.reactStrictMode).toBe(true);
    expect(out.turbopack.resolveAlias).toEqual(input.turbopack.resolveAlias);
    expect(out.turbopack.rules['*.css']).toEqual(input.turbopack.rules['*.css']);
    expect(out.turbopack.rules['*.tsx']).toEqual({
      type: 'typescript',
      condition: { not: 'foreign' },
      loaders: [
        'existing-loader',
        { loader: expect.stringMatching(/\/loader\.cjs$/), options: { root: '/project' } },
      ],
    });
    expect(out.turbopack).toMatchObject({
      rules: {
        '*.jsx': {
          condition: { not: 'foreign' },
          loaders: [{ loader: expect.any(String), options: { root: '/project' } }],
        },
      },
    });
    expect(JSON.parse(JSON.stringify(out.turbopack))).toEqual(out.turbopack);
    expect(existingRule).toEqual({ loaders: ['existing-loader'], type: 'typescript' });
    expect(out.turbopack.rules['*.tsx']).not.toHaveProperty('as');
  });

  it('preserves existing conditions while excluding foreign files', () => {
    const out = withClicklore({
      turbopack: { rules: { '*.tsx': { condition: 'browser', loaders: ['existing'] } } },
    });
    expect(out.turbopack.rules['*.tsx']).toMatchObject({
      condition: { all: ['browser', { not: 'foreign' }] },
      loaders: ['existing', { options: { root: process.cwd() } }],
    });
  });

  it('supports loader shorthand and conditional rule collections', () => {
    const conditional = { condition: 'browser', loaders: ['browser-loader'] };
    const out = withClicklore({
      turbopack: { rules: { '*.tsx': ['first-loader'], '*.jsx': [conditional] } },
    });
    expect(out.turbopack.rules['*.tsx']).toMatchObject({
      condition: { not: 'foreign' },
      loaders: ['first-loader', { loader: expect.any(String) }],
    });
    expect(out.turbopack.rules['*.jsx']).toEqual([
      conditional,
      {
        condition: { not: 'foreign' },
        loaders: [{ loader: expect.any(String), options: { root: process.cwd() } }],
      },
    ]);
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
            test: /\.[jt]sx$/,
            exclude: /node_modules/,
            enforce: 'pre',
            use: [
              { loader: expect.stringMatching(/\/loader\.cjs$/), options: { root: '/project' } },
            ],
          },
        ],
      },
    });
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
