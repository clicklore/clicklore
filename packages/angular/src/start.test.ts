import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart } from '@angular/router';
import { identify, reset, setRoute } from '@clicklore/browser';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RouteSnapshot } from './route';
import { trackRoutes, userSync } from './start';

vi.mock('@clicklore/browser', () => ({
  identify: vi.fn(),
  reset: vi.fn(),
  setRoute: vi.fn(),
}));

function router() {
  const root: RouteSnapshot = {
    routeConfig: null,
    firstChild: {
      routeConfig: { path: 'projects' },
      firstChild: { routeConfig: { path: ':id' }, firstChild: null },
    },
  };
  return { events: new Subject<unknown>(), routerState: { snapshot: { root } } };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('trackRoutes', () => {
  it('reports templates for completed navigations only', () => {
    const r = router();
    trackRoutes(r, vi.fn());

    r.events.next(new NavigationStart(1, '/projects/42'));
    r.events.next(new NavigationCancel(1, '/projects/42', 'guard'));
    r.events.next(new NavigationError(1, '/projects/42', new Error('failed')));
    expect(setRoute).not.toHaveBeenCalled();

    r.events.next(new NavigationEnd(1, '/projects/42', '/projects/42'));
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/projects/:id');

    r.routerState.snapshot.root = { routeConfig: { path: 'settings' }, firstChild: null };
    r.events.next(new NavigationEnd(2, '/settings', '/settings'));
    expect(setRoute).toHaveBeenLastCalledWith('/settings');
  });

  it('unsubscribes when the application is destroyed', () => {
    const r = router();
    const onDestroy = vi.fn<(fn: () => void) => void>();
    trackRoutes(r, onDestroy);
    const destroy = onDestroy.mock.calls[0]?.[0];
    expect(destroy).toBeTypeOf('function');
    destroy?.();

    r.events.next(new NavigationEnd(1, '/projects/42', '/projects/42'));
    expect(setRoute).not.toHaveBeenCalled();
  });
});

describe('userSync', () => {
  it('identifies, re-identifies on trait changes, and resets on logout and user switches', () => {
    const sync = userSync();
    sync(null);
    sync(undefined);
    expect(identify).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();

    sync({ id: 'u1', traits: { plan: 'pro' } });
    sync({ id: 'u1', traits: { plan: 'pro' } });
    expect(identify).toHaveBeenCalledExactlyOnceWith('u1', { plan: 'pro' });

    sync({ id: 'u1', traits: { plan: 'team' } });
    expect(identify).toHaveBeenLastCalledWith('u1', { plan: 'team' });

    sync({ id: 'u2' });
    expect(reset).toHaveBeenCalledOnce();
    expect(identify).toHaveBeenLastCalledWith('u2', undefined);

    sync(null);
    expect(reset).toHaveBeenCalledTimes(2);
  });

  it('compares traits JSON cannot encode by reference', () => {
    const sync = userSync();
    const traits = { seats: 10n };
    sync({ id: 'u1', traits });
    sync({ id: 'u1', traits });
    expect(identify).toHaveBeenCalledExactlyOnceWith('u1', traits);
    sync({ id: 'u1', traits: { seats: 11n } });
    expect(identify).toHaveBeenCalledTimes(2);
  });
});
