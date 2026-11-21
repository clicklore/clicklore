import {
  type ApplicationRef,
  type EnvironmentProviders,
  InjectionToken,
  inject,
  NgZone,
  PLATFORM_ID,
  type Provider,
  provideAppInitializer,
  provideZonelessChangeDetection,
  signal,
} from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import { provideRouter, Router, type Routes, withHashLocation } from '@angular/router';
import { clicklore, identify, init, reset, setRoute } from '@clicklore/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as entry from './index';
import {
  CLICKLORE,
  type ClickloreAngularConfig,
  type ClickloreUser,
  provideClicklore,
} from './index';

vi.mock('@clicklore/browser', () => {
  const api = {
    track: vi.fn(),
    identify: vi.fn(),
    group: vi.fn(),
    reset: vi.fn(),
    setRoute: vi.fn(),
    optIn: vi.fn(),
    optOut: vi.fn(),
    flush: vi.fn(),
    shutdown: vi.fn(),
    getAnonymousId: vi.fn(),
    getSessionId: vi.fn(),
  };
  return { ...api, init: vi.fn(), clicklore: api, SDK_VERSION: 'test' };
});

const config = { projectKey: 'cl_test', host: 'https://ingest.example.com' };
const routes: Routes = [
  { path: '', children: [] },
  { path: 'projects/:id', children: [{ path: 'settings', children: [] }] },
];
const apps: ApplicationRef[] = [];

async function start(
  options: ClickloreAngularConfig,
  providers: Array<Provider | EnvironmentProviders> = [],
): Promise<ApplicationRef> {
  const app = await createApplication({
    providers: [provideZonelessChangeDetection(), ...providers, provideClicklore(options)],
  });
  apps.push(app);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  for (const app of apps.splice(0)) if (!app.destroyed) app.destroy();
  vi.restoreAllMocks();
});

describe('provideClicklore', () => {
  it('initializes the SDK and reports router templates', async () => {
    const app = await start({ ...config, trackRoutes: true }, [provideRouter(routes)]);
    expect(init).toHaveBeenCalledExactlyOnceWith(config);

    const router = app.injector.get(Router);
    await router.navigateByUrl('/projects/42/settings');
    expect(setRoute).toHaveBeenLastCalledWith('/projects/:id/settings');
    await router.navigateByUrl('/projects/43/settings');
    expect(setRoute).toHaveBeenLastCalledWith('/projects/:id/settings');
    expect(setRoute).toHaveBeenCalledTimes(2);
  });

  it('can leave route templates to the SDK', async () => {
    const app = await start({ ...config, trackRoutes: false }, [provideRouter(routes)]);
    await app.injector.get(Router).navigateByUrl('/projects/42');
    expect(init).toHaveBeenCalledExactlyOnceWith(config);
    expect(setRoute).not.toHaveBeenCalled();
  });

  it('initializes without a router', async () => {
    await start(config);
    expect(init).toHaveBeenCalledExactlyOnceWith(config);
  });

  it('initializes the browser SDK through runOutsideAngular', async () => {
    let outside = false;
    const outsideAtInit = vi.fn(() => outside);
    vi.mocked(init).mockImplementationOnce(() => {
      outsideAtInit();
    });
    await start(config, [
      provideAppInitializer(() => {
        const zone = inject(NgZone);
        vi.spyOn(zone, 'runOutsideAngular').mockImplementation((run) => {
          outside = true;
          try {
            return run();
          } finally {
            outside = false;
          }
        });
      }),
    ]);
    expect(outsideAtInit).toHaveReturnedWith(true);
  });

  it('does not report hash location routes and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const app = await start(config, [provideRouter(routes, withHashLocation())]);
    await app.injector.get(Router).navigateByUrl('/projects/42');
    expect(init).toHaveBeenCalledOnce();
    expect(setRoute).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('withHashLocation'));
  });

  it('does nothing on the server', async () => {
    const user = signal<ClickloreUser | null>({ id: 'u1' });
    const app = await start({ ...config, user: () => user }, [
      provideRouter(routes),
      { provide: PLATFORM_ID, useValue: 'server' },
    ]);
    await app.injector.get(Router).navigateByUrl('/projects/42');
    app.tick();
    expect(init).not.toHaveBeenCalled();
    expect(setRoute).not.toHaveBeenCalled();
    expect(identify).not.toHaveBeenCalled();
  });

  it('keeps a user signal from an injected service in sync', async () => {
    const AUTH = new InjectionToken<{ user: ReturnType<typeof signal<ClickloreUser | null>> }>(
      'auth',
    );
    const auth = { user: signal<ClickloreUser | null>(null) };
    const app = await start({ ...config, user: () => inject(AUTH).user }, [
      { provide: AUTH, useValue: auth },
    ]);
    app.tick();
    expect(identify).not.toHaveBeenCalled();

    auth.user.set({ id: 'u1', traits: { plan: 'pro' } });
    app.tick();
    expect(identify).toHaveBeenCalledExactlyOnceWith('u1', { plan: 'pro' });

    auth.user.set({ id: 'u2' });
    app.tick();
    expect(reset).toHaveBeenCalledOnce();
    expect(identify).toHaveBeenLastCalledWith('u2', undefined);

    auth.user.set(null);
    app.tick();
    expect(reset).toHaveBeenCalledTimes(2);

    app.destroy();
    auth.user.set({ id: 'u3' });
    expect(identify).toHaveBeenCalledTimes(2);
  });
});

describe('CLICKLORE', () => {
  it('provides the SDK API without provideClicklore', async () => {
    const app = await createApplication({ providers: [provideZonelessChangeDetection()] });
    apps.push(app);
    expect(app.injector.get(CLICKLORE)).toBe(clicklore);
  });
});

describe('@clicklore/angular', () => {
  it('re-exports the whole SDK API', async () => {
    const sdk = await vi.importActual<Record<string, unknown>>('@clicklore/browser');
    const exported: Record<string, unknown> = entry;
    for (const name of Object.keys(sdk)) expect(exported, name).toHaveProperty(name);
  });
});
