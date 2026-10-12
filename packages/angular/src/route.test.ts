import { describe, expect, it } from 'vitest';
import { type RouteSnapshot, routeTemplate } from './route';

function route(path: string | undefined, firstChild: RouteSnapshot | null = null): RouteSnapshot {
  return { routeConfig: { path }, firstChild };
}

describe('routeTemplate', () => {
  it('joins nested route templates and preserves param tokens', () => {
    const root = route('', route('projects', route(':id', route('settings'))));
    expect(routeTemplate(root)).toBe('/projects/:id/settings');
  });

  it('skips pathless lazy-loaded parents and missing route configs', () => {
    const root: RouteSnapshot = {
      routeConfig: null,
      firstChild: route('', route('projects', route('', route(':id', route('settings'))))),
    };
    expect(routeTemplate(root)).toBe('/projects/:id/settings');
  });

  it('returns the root path for an empty route tree', () => {
    expect(routeTemplate({ routeConfig: null, firstChild: null })).toBe('/');
    expect(routeTemplate(route(''))).toBe('/');
    expect(routeTemplate(route(undefined, route('')))).toBe('/');
  });

  it('preserves paths containing multiple segments', () => {
    expect(routeTemplate(route('projects/:id', route('settings')))).toBe('/projects/:id/settings');
  });
});
