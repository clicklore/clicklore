import { describe, expect, it } from 'vitest';
import { isIdSegment, routeTemplate } from './routes';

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

  it('redacts JWTs and email segments, including percent-encoded addresses', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl';
    expect(routeTemplate(`/auth/callback/${jwt}`)).toBe('/auth/callback/:id');
    expect(routeTemplate('/invite/jane.doe%2Btest%40example.com')).toBe('/invite/:id');
    expect(routeTemplate('/profile/jane@example.com/settings')).toBe('/profile/:id/settings');
    expect(routeTemplate('/docs/v1.2.3/index.html')).toBe('/docs/v1.2.3/index.html');
  });

  it('keeps words and short slugs', () => {
    for (const s of ['settings', 'sign-up', 'billing', 'v2', 'page-2', 'en-US', 'dashboard']) {
      expect(isIdSegment(s)).toBe(false);
    }
  });
});
