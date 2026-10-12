import { describe, expect, it } from 'vitest';
import { isIdSegment, routeTemplate } from './routes';
import { clean, redact, truncate } from './text';

describe('clean', () => {
  it('collapses whitespace and truncates', () => {
    expect(clean('  Save \n  changes ', 80)).toBe('Save changes');
    expect(clean('a'.repeat(100), 10)).toBe(`${'a'.repeat(9)}…`);
    expect(clean(null, 10)).toBe('');
    expect(clean('   ', 10)).toBe('');
  });

  it('redacts personal and secret-looking values', () => {
    expect(redact('Invite jane.doe@acme.io now')).toBe('Invite [email] now');
    expect(redact('Order 4111 1111 1111 1111')).toBe('Order [number]');
    expect(redact('Call +48 600 700 800')).toBe('Call [number]');
    expect(redact('id 3f2b8c1e-2a4d-4c6b-9e1f-0a1b2c3d4e5f')).toBe('id [id]');
    expect(redact('token sk_live_51H8xY2eZvKYlo2C0aBcDeFgHiJ')).toBe('token [token]');
  });

  it('keeps ordinary captions intact', () => {
    for (const s of [
      'Save changes',
      'Upgrade to Pro',
      'Page 2 of 10',
      'Q3 2026 report',
      'Export CSV',
    ]) {
      expect(redact(s)).toBe(s);
    }
  });
});

describe('truncate', () => {
  it('never splits a surrogate pair or leaves a lone surrogate', () => {
    expect(truncate('ab😀cd', 3)).toBe('ab');
    expect(truncate('ab😀cd', 4)).toBe('ab😀');
    expect(truncate('x\ud83d y', 10)).toBe('x\ufffd y');
    expect(clean('😀'.repeat(50), 10)).toBe(`${'😀'.repeat(4)}…`);
  });
});

describe('routeTemplate', () => {
  it('replaces id-like segments', () => {
    expect(routeTemplate('/')).toBe('/');
    expect(routeTemplate('')).toBe('/');
    expect(routeTemplate('/projects/123/settings')).toBe('/projects/:id/settings');
    expect(routeTemplate('/p/3f2b8c1e-2a4d-4c6b-9e1f-0a1b2c3d4e5f')).toBe('/p/:id');
    expect(routeTemplate('/o/507f1f77bcf86cd799439011')).toBe('/o/:id');
    expect(routeTemplate('/r/V1StGXR8_Z5jdHi6B-myT')).toBe('/r/:id');
    expect(routeTemplate('/keys/cl_8f2k3j')).toBe('/keys/:id');
    expect(routeTemplate('/settings/billing/')).toBe('/settings/billing');
  });

  it('keeps words and short slugs', () => {
    for (const s of ['settings', 'sign-up', 'billing', 'v2', 'page-2', 'en-US', 'dashboard']) {
      expect(isIdSegment(s)).toBe(false);
    }
  });
});
