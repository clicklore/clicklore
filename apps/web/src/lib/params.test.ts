import { describe, expect, it } from 'vitest';
import { loginHref, safeNextPath } from './login';
import { first, hrefWith, intParam } from './params';
import { parseRange, rangeQuery } from './range';

describe('search params', () => {
  it('takes the first value', () => {
    expect(first(['a', 'b'])).toBe('a');
    expect(first('a')).toBe('a');
    expect(first(undefined)).toBeUndefined();
  });

  it('parses non-negative integers with a fallback', () => {
    expect(intParam('50', 0)).toBe(50);
    expect(intParam(['10', '20'], 0)).toBe(10);
    expect(intParam('-5', 0)).toBe(0);
    expect(intParam('abc', 7)).toBe(7);
    expect(intParam(undefined, 3)).toBe(3);
  });

  it('builds hrefs keeping, overriding and removing params', () => {
    const current = { range: '7d', q: 'export', offset: '50', empty: '' };
    expect(hrefWith('/p/1/features', current, { offset: null, sort: 'people' })).toBe(
      '/p/1/features?range=7d&q=export&sort=people',
    );
    expect(hrefWith('/p/1/people', {}, { who: undefined })).toBe('/p/1/people');
  });
});

describe('ranges', () => {
  it('falls back to the default range', () => {
    expect(parseRange('7d')).toBe('7d');
    expect(parseRange('1y')).toBe('30d');
    expect(parseRange(undefined)).toBe('30d');
  });

  it('carries only a non-default range', () => {
    expect(rangeQuery('30d')).toBe('');
    expect(rangeQuery('24h')).toBe('?range=24h');
    expect(rangeQuery('7d', { area: 'Data export' })).toBe('?area=Data+export&range=7d');
    expect(rangeQuery('30d', { area: 'Billing' })).toBe('?area=Billing');
  });
});

describe('sign-in redirects', () => {
  it('accepts paths on this site', () => {
    expect(safeNextPath('/p/1/features?range=7d#top')).toBe('/p/1/features?range=7d#top');
    expect(loginHref('/p/1/people')).toBe('/login?next=%2Fp%2F1%2Fpeople');
    expect(loginHref('/')).toBe('/login');
    expect(loginHref(null)).toBe('/login');
  });

  it('rejects anything that leaves the site or loops back to sign-in', () => {
    for (const value of [
      'https://evil.example/',
      '//evil.example/x',
      '/\\evil.example',
      '/\t/evil.example',
      'javascript:alert(1)',
      'p/1',
      '/login?next=/p/1',
      '/signup',
    ]) {
      expect(safeNextPath(value)).toBeNull();
    }
  });
});
