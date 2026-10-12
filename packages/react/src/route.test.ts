import { describe, expect, it } from 'vitest';
import { templateFromParams } from './route';

describe('templateFromParams', () => {
  it('replaces dynamic segments with their param names', () => {
    expect(templateFromParams('/projects/42/settings', { id: '42' })).toBe(
      '/projects/[id]/settings',
    );
    expect(templateFromParams('/o/acme/p/7', { org: 'acme', pid: '7' })).toBe('/o/[org]/p/[pid]');
  });

  it('handles catch-all params', () => {
    expect(templateFromParams('/docs/a/b/c', { slug: ['a', 'b', 'c'] })).toBe('/docs/[...slug]');
    expect(templateFromParams('/docs', { slug: [] })).toBe('/docs');
  });

  it('claims each segment once when values repeat', () => {
    expect(templateFromParams('/u/1/posts/1', { user: '1', post: '1' })).toBe(
      '/u/[user]/posts/[post]',
    );
  });

  it('matches encoded segments and leaves static paths alone', () => {
    expect(templateFromParams('/t/hello%20world', { tag: 'hello world' })).toBe('/t/[tag]');
    expect(templateFromParams('/about', {})).toBe('/about');
    expect(templateFromParams('/', null)).toBe('/');
  });
});
