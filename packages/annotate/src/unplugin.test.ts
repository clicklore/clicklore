import type { TransformHookFilter } from 'unplugin';
import { describe, expect, it } from 'vitest';
import { isIncluded, resolveOptions } from './options';
import { unplugin } from './unplugin';

function transformHook(options: Parameters<typeof unplugin.raw>[0]) {
  const plugin = unplugin.raw(options, { framework: 'vite', versions: {} });
  const hook = plugin.transform;
  if (typeof hook !== 'object' || !hook) throw new Error('Expected an object transform hook');
  return { plugin, filter: hook.filter as TransformHookFilter, handler: hook.handler };
}

function test(pattern: unknown, value: string): boolean {
  if (!(pattern instanceof RegExp)) throw new Error('Expected a RegExp filter');
  return pattern.test(value);
}

describe('unplugin', () => {
  it('pre-filters ids and code natively and transforms the clean filename', () => {
    const { plugin, filter, handler } = transformHook({ root: '/project' });
    expect(plugin.name).toBe('clicklore-annotate');
    expect(plugin.enforce).toBe('pre');
    expect(plugin).not.toHaveProperty('transformInclude');

    const id = filter.id as { include: unknown; exclude: unknown };
    for (const file of ['/project/src/view.tsx?import', '/project/src/view.js', '/p/a.mjs']) {
      expect(test(id.include, file), file).toBe(true);
    }
    for (const file of ['/project/src/view.ts', '/project/src/view.css?inline']) {
      expect(test(id.include, file), file).toBe(false);
    }
    expect(test(id.exclude, '/project/node_modules/view.tsx')).toBe(true);
    expect(test(filter.code, 'const a = <b />')).toBe(true);
    expect(test(filter.code, 'const a = 1 < 2')).toBe(false);

    const out = handler.call(
      {} as ThisParameterType<typeof handler>,
      'const View = () => <button />;',
      '/project/src/view.tsx?import',
    );
    expect(out).toMatchObject({
      code: expect.stringMatching(
        /^const View = \(\) => <button data-cl=\{"View src\/view\.tsx:1 #[0-9a-z]+"\} \/>;$/,
      ),
    });
  });

  it('leaves custom patterns to the handler, which tests them against root-relative paths', () => {
    const { filter, handler } = transformHook({ root: '/project', include: /^src\/.*\.vue\.tsx$/ });
    expect(filter.id).toEqual({ exclude: expect.any(RegExp) });
    expect(transformHook({ include: /x/, exclude: /y/ }).filter.id).toBeUndefined();
    const run = (id: string) =>
      handler.call({} as ThisParameterType<typeof handler>, 'const V = () => <a />;', id);
    expect(run('/project/src/view.vue.tsx')).not.toBeNull();
    expect(run('/project/src/view.tsx')).toBeNull();
    // Vue SFC sub-modules carry the language in the query, but the file itself is not JSX.
    expect(
      transformHook({}).handler.call(
        {} as never,
        'const V = () => <a />;',
        '/p/A.vue?vue&lang.tsx',
      ),
    ).toBeNull();
  });

  it('honors custom filters and handles stateful regexes consistently', () => {
    const include = /src\/.*\.tsx$/g;
    const options = resolveOptions({ root: '/project', include, exclude: /ignored/g });
    include.lastIndex = 10;
    for (let i = 0; i < 3; i++) {
      expect(isIncluded('/project/src/view.tsx', options)).toBe(true);
      expect(isIncluded('/project/src/ignored.tsx', options)).toBe(false);
      expect(isIncluded('/project/test/view.tsx', options)).toBe(false);
    }
    expect(include.lastIndex).toBe(10);
    expect(isIncluded('C:\\project\\node_modules\\view.tsx', resolveOptions())).toBe(false);
  });
});
