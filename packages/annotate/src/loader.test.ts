import { describe, expect, it, vi } from 'vitest';
import clickloreLoader from './loader';

describe('clickloreLoader', () => {
  it('uses the resource path and options and returns a source map', () => {
    const callback = vi.fn();
    clickloreLoader.call(
      {
        resourcePath: '/project/src/save-button.tsx',
        getOptions: () => ({ root: '/project' }),
        callback,
      },
      'const SaveButton = () => <button onClick={save} />;',
    );
    expect(callback).toHaveBeenCalledExactlyOnceWith(
      null,
      expect.stringMatching(
        /^const SaveButton = \(\) => <button data-cl=\{"\*SaveButton src\/save-button\.tsx:1 #[0-9a-z]+"\} onClick=\{save\} \/>;$/,
      ),
      expect.objectContaining({ version: 3, sources: ['/project/src/save-button.tsx'] }),
    );
  });

  it('preserves unmodified source and its incoming map without getOptions', () => {
    const callback = vi.fn();
    const source = 'const View = () => <div />;';
    const map = { version: 3, mappings: 'AAAA' };
    clickloreLoader.call({ resourcePath: '/project/src/view.tsx', callback }, source, map);
    expect(callback).toHaveBeenCalledExactlyOnceWith(null, source, map);
  });

  it('passes invalid user code through unchanged', () => {
    const callback = vi.fn();
    clickloreLoader.call({ resourcePath: '/project/src/view.tsx', callback }, '<button');
    expect(callback).toHaveBeenCalledExactlyOnceWith(null, '<button', undefined);
  });

  it.each([
    ['serialized', { source: '^src\\/legacy\\/', flags: '' }],
    ['RegExp', /^src\/legacy\//],
  ])('applies %s include and exclude options to root-relative paths', (_kind, exclude) => {
    const source = 'const View = () => <button />;';
    const run = (resourcePath: string) => {
      const callback = vi.fn();
      clickloreLoader.call(
        { resourcePath, getOptions: () => ({ root: '/project', exclude }), callback },
        source,
      );
      return callback.mock.calls[0]?.[1];
    };
    expect(run('/project/src/legacy/view.tsx')).toBe(source);
    expect(run('/project/src/view.tsx')).toContain('data-cl=');
  });
});
