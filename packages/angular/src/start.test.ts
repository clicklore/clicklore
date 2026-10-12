import type { EnvironmentProviders } from '@angular/core';
import { init, setRoute } from '@clicklore/browser';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { provideClicklore } from './index';
import type { RouteSnapshot } from './route';
import { startClicklore } from './start';

vi.mock('@clicklore/browser', () => ({
  init: vi.fn(),
  setRoute: vi.fn(),
}));

const config = { projectKey: 'cl_test', host: 'https://ingest.example.com' };

function dependencies() {
  const events = new Subject<unknown>();
  const root: RouteSnapshot = {
    routeConfig: null,
    firstChild: {
      routeConfig: { path: 'projects' },
      firstChild: { routeConfig: { path: ':id' }, firstChild: null },
    },
  };
  return {
    isBrowser: true,
    router: { events, routerState: { snapshot: { root } } },
    onDestroy: vi.fn<(fn: () => void) => void>(),
    // Angular's partially compiled router requires an unavailable JIT compiler in Node.
    isNavigationEnd: vi.fn(
      (event: unknown) =>
        typeof event === 'object' && event !== null && 'type' in event && event.type === 'end',
    ),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('startClicklore', () => {
  it('initializes with SDK config without trackRoutes', () => {
    const deps = dependencies();
    startClicklore({ ...config, trackRoutes: true }, deps);
    expect(init).toHaveBeenCalledExactlyOnceWith(config);
    expect(deps.onDestroy).toHaveBeenCalledOnce();
  });

  it('reports templates for completed navigations by default', () => {
    const deps = dependencies();
    startClicklore(config, deps);

    deps.router.events.next({ type: 'start', url: '/projects/42' });
    deps.router.events.next({ type: 'cancel', url: '/projects/42' });
    deps.router.events.next({ type: 'error', url: '/projects/42' });
    expect(setRoute).not.toHaveBeenCalled();

    deps.router.events.next({ type: 'end', url: '/projects/42' });
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/projects/:id');

    deps.router.routerState.snapshot.root = {
      routeConfig: { path: 'settings' },
      firstChild: null,
    };
    deps.router.events.next({ type: 'end', url: '/settings' });
    expect(setRoute).toHaveBeenLastCalledWith('/settings');
  });

  it('unsubscribes when the application is destroyed', () => {
    const deps = dependencies();
    startClicklore(config, deps);
    const destroy = deps.onDestroy.mock.calls[0]?.[0];
    expect(destroy).toBeTypeOf('function');
    destroy?.();

    deps.router.events.next({ type: 'end', url: '/projects/42' });
    expect(deps.isNavigationEnd).not.toHaveBeenCalled();
    expect(setRoute).not.toHaveBeenCalled();
  });

  it('initializes without subscribing when route tracking is disabled', () => {
    const deps = dependencies();
    startClicklore({ ...config, trackRoutes: false }, deps);
    deps.router.events.next({ type: 'end', url: '/projects/42' });

    expect(init).toHaveBeenCalledExactlyOnceWith(config);
    expect(deps.onDestroy).not.toHaveBeenCalled();
    expect(deps.isNavigationEnd).not.toHaveBeenCalled();
    expect(setRoute).not.toHaveBeenCalled();
  });

  it('initializes without a router', () => {
    const deps = { ...dependencies(), router: null };
    startClicklore(config, deps);

    expect(init).toHaveBeenCalledExactlyOnceWith(config);
    expect(deps.onDestroy).not.toHaveBeenCalled();
    expect(setRoute).not.toHaveBeenCalled();
  });

  it('does nothing on the server', () => {
    const deps = { ...dependencies(), isBrowser: false };
    startClicklore(config, deps);
    deps.router.events.next({ type: 'end', url: '/projects/42' });

    expect(init).not.toHaveBeenCalled();
    expect(setRoute).not.toHaveBeenCalled();
    expect(deps.isNavigationEnd).not.toHaveBeenCalled();
    expect(deps.onDestroy).not.toHaveBeenCalled();
  });
});

it('types provideClicklore as returning environment providers without bootstrapping Angular', () => {
  expectTypeOf<ReturnType<typeof provideClicklore>>().toEqualTypeOf<EnvironmentProviders>();
});
