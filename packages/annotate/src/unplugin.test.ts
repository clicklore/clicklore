import { describe, expect, it } from 'vitest';
import { isIncluded, resolveOptions } from './options';
import { unplugin } from './unplugin';

describe('unplugin', () => {
  it('filters query-bearing module ids and transforms the clean filename', () => {
    const plugin = unplugin.raw({ root: '/project' }, { framework: 'vite', versions: {} });
    expect(plugin.name).toBe('clicklore-annotate');
    expect(plugin.enforce).toBe('pre');
    expect(plugin.transformInclude?.('/project/src/view.tsx?import')).toBe(true);
    expect(plugin.transformInclude?.('/project/node_modules/view.tsx?import')).toBe(false);
    expect(plugin.transformInclude?.('/project/src/view.ts')).toBe(false);
    const transform = plugin.transform;
    if (typeof transform !== 'function') throw new Error('Expected a transform hook');
    const out = transform.call(
      {} as ThisParameterType<typeof transform>,
      'const View = () => <button />;',
      '/project/src/view.tsx?import',
    );
    expect(out).toMatchObject({
      code: 'const View = () => <button data-cl={"View src/view.tsx:1"} />;',
    });
  });

  it('honors custom filters and handles stateful regexes consistently', () => {
    const include = /src\/.*\.tsx$/g;
    const options = resolveOptions({ include, exclude: /ignored/g });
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
