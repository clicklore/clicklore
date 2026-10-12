import { describe, expect, it } from 'vitest';
import { compileOrigins, isValidOriginEntry } from './origins';

describe('compileOrigins', () => {
  it('allows everything when the list is empty', () => {
    const allow = compileOrigins([]);
    expect(allow('https://anything.example')).toBe(true);
    expect(allow(undefined)).toBe(true);
  });

  it('matches exact origins', () => {
    const allow = compileOrigins(['https://app.example.com', 'http://localhost:3000']);
    expect(allow('https://app.example.com')).toBe(true);
    expect(allow('http://localhost:3000')).toBe(true);
    expect(allow('http://app.example.com')).toBe(false);
    expect(allow('https://app.example.com.evil.io')).toBe(false);
    expect(allow('http://localhost:3001')).toBe(false);
    expect(allow(undefined)).toBe(false);
  });

  it('normalises default ports in exact entries', () => {
    expect(compileOrigins(['https://app.example.com:443'])('https://app.example.com')).toBe(true);
  });

  it('supports wildcard ports', () => {
    const allow = compileOrigins(['http://localhost:*']);
    expect(allow('http://localhost:5173')).toBe(true);
    expect(allow('http://localhost')).toBe(true);
    expect(allow('https://localhost:5173')).toBe(false);
    expect(allow('http://localhost.evil.io:5173')).toBe(false);
  });

  it('supports wildcard subdomains but not the apex', () => {
    const allow = compileOrigins(['https://*.example.com']);
    expect(allow('https://a.example.com')).toBe(true);
    expect(allow('https://a.b.example.com')).toBe(true);
    expect(allow('https://example.com')).toBe(false);
    expect(allow('https://badexample.com')).toBe(false);
    expect(allow('https://a.example.com:8443')).toBe(false);
  });

  it('rejects malformed origins', () => {
    expect(compileOrigins(['https://a.com'])('not a url')).toBe(false);
    expect(compileOrigins(['https://*.a.com'])('not a url')).toBe(false);
  });

  it('skips bad stored entries instead of throwing, and keeps the valid ones', () => {
    const allow = compileOrigins([
      'http://localhost:99999',
      'https://1.2.3.999',
      'http://[1]',
      'https://*.1.2.3.4',
      'garbage',
      'https://app.example.com',
    ]);
    expect(allow('https://app.example.com')).toBe(true);
    expect(allow('http://localhost:9999')).toBe(false);
    // only bad entries: nothing matches (fail closed), but it still does not throw
    expect(compileOrigins(['http://localhost:99999'])('http://localhost:9999')).toBe(false);
  });

  it('matches IP and IPv6 hosts in the normalised form browsers send', () => {
    expect(compileOrigins(['http://[::1]:3000'])('http://[::1]:3000')).toBe(true);
    expect(compileOrigins(['http://[0:0::1]:*'])('http://[::1]:5173')).toBe(true);
    expect(compileOrigins(['HTTP://LOCALHOST:8080'])('http://localhost:8080')).toBe(true);
  });
});

describe('isValidOriginEntry', () => {
  it('accepts origins and wildcard forms only', () => {
    for (const ok of [
      'https://a.com',
      'http://localhost:7003',
      'http://localhost:*',
      'https://*.a.com',
      'http://[::1]:3000',
      'http://localhost:65535',
      'https://1.2.3.4',
    ]) {
      expect(isValidOriginEntry(ok)).toBe(true);
    }
    for (const bad of [
      'a.com',
      'https://a.com/path',
      'ftp://a.com',
      'https://*',
      'https://a.*.com',
      '*',
      'http://localhost:99999',
      'http://localhost:65536',
      'https://1.2.3.999',
      'http://[1]',
      'http://[::1',
      'https://*.1.2.3.4',
    ]) {
      expect(isValidOriginEntry(bad)).toBe(false);
    }
  });
});
