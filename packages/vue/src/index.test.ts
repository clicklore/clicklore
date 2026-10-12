import { group, identify, init, reset, setRoute, track } from '@clicklore/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type App, createApp, defineComponent, h, inject } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { CLICKLORE_KEY, ClicklorePlugin, routeTemplate, useClicklore } from './index';

vi.mock('@clicklore/browser', () => ({
  init: vi.fn(),
  track: vi.fn(),
  identify: vi.fn(),
  group: vi.fn(),
  reset: vi.fn(),
  setRoute: vi.fn(),
}));

const config = { projectKey: 'cl_test', host: 'https://ingest.example.com', debug: true };
const api = { track, identify, group, reset, setRoute };
const mountedApps: App[] = [];
const page = defineComponent({ render: () => h('div') });

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: page },
      {
        path: '/projects',
        component: page,
        children: [
          {
            path: ':id',
            component: page,
            children: [{ path: 'settings', component: page }],
          },
        ],
      },
      { path: '/blocked', component: page },
      { path: '/trailing/', component: page },
    ],
  });
}

function mount(app: App) {
  const container = document.createElement('div');
  document.body.append(container);
  app.mount(container);
  mountedApps.push(app);
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const app of mountedApps.splice(0)) app.unmount();
  document.body.replaceChildren();
});

describe('ClicklorePlugin', () => {
  it('initializes with SDK config without the router', async () => {
    const router = makeRouter();
    await router.push('/');
    const app = createApp(page);
    app.use(ClicklorePlugin, { ...config, router });

    expect(init).toHaveBeenCalledExactlyOnceWith(config);
    expect(app.config.globalProperties.$clicklore).toEqual(api);
    expect(app.runWithContext(() => inject(CLICKLORE_KEY))).toBe(
      app.config.globalProperties.$clicklore,
    );
    await router.isReady();
  });

  it('reports param and nested route templates after navigation', async () => {
    const router = makeRouter();
    await router.push('/');
    createApp(page).use(ClicklorePlugin, { ...config, router });
    await router.isReady();
    vi.mocked(setRoute).mockClear();

    await router.push('/projects/42');
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/projects/:id');

    await router.push('/projects/42/settings');
    expect(setRoute).toHaveBeenLastCalledWith('/projects/:id/settings');
  });

  it('reports the current route when an already navigated router is ready', async () => {
    const router = makeRouter();
    await router.push('/projects/42');
    createApp(page).use(ClicklorePlugin, { ...config, router });
    expect(setRoute).not.toHaveBeenCalled();

    await router.isReady();
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/projects/:id');
  });

  it('ignores aborted and duplicate navigations', async () => {
    const router = makeRouter();
    router.beforeEach((to) => to.path !== '/blocked');
    await router.push('/');
    createApp(page).use(ClicklorePlugin, { ...config, router });
    await router.isReady();
    vi.mocked(setRoute).mockClear();

    expect(await router.push('/blocked')).toBeTruthy();
    expect(setRoute).not.toHaveBeenCalled();

    await router.push('/projects/42');
    vi.mocked(setRoute).mockClear();
    expect(await router.push('/projects/42')).toBeTruthy();
    expect(setRoute).not.toHaveBeenCalled();
  });

  it('handles an aborted initial navigation and tracks later successful routes', async () => {
    const router = makeRouter();
    const removeGuard = router.beforeEach(() => false);
    createApp(page).use(ClicklorePlugin, { ...config, router });

    expect(await router.push('/blocked')).toBeTruthy();
    expect(setRoute).not.toHaveBeenCalled();

    removeGuard();
    await router.push('/projects/42');
    expect(setRoute).toHaveBeenCalledExactlyOnceWith('/projects/:id');
  });

  it('does nothing during SSR', () => {
    const router = makeRouter();
    const afterNavigation = vi.spyOn(router, 'afterEach');
    const ready = vi.spyOn(router, 'isReady');
    const app = createApp(page);
    const provide = vi.spyOn(app, 'provide');
    vi.stubGlobal('window', undefined);

    app.use(ClicklorePlugin, { ...config, router });

    expect(init).not.toHaveBeenCalled();
    expect(setRoute).not.toHaveBeenCalled();
    expect(afterNavigation).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
    expect(provide).not.toHaveBeenCalled();
    expect(app.config.globalProperties.$clicklore).toBeUndefined();
  });
});

describe('routeTemplate', () => {
  it('uses the full path of the last matched record', async () => {
    const router = makeRouter();
    await router.push('/projects/42/settings');
    expect(routeTemplate(router.currentRoute.value)).toBe('/projects/:id/settings');
  });

  it('strips trailing slashes from matched and fallback paths and preserves the root', async () => {
    const router = makeRouter();
    await router.push('/trailing/');
    expect(routeTemplate(router.currentRoute.value)).toBe('/trailing');
    expect(routeTemplate({ ...router.currentRoute.value, matched: [], path: '/unmatched/' })).toBe(
      '/unmatched',
    );

    await router.push('/');
    expect(routeTemplate(router.currentRoute.value)).toBe('/');
    expect(routeTemplate({ ...router.currentRoute.value, matched: [] })).toBe('/');
  });
});

describe('useClicklore', () => {
  it('returns the provided API inside a mounted component', () => {
    let actual: ReturnType<typeof useClicklore> | undefined;
    let provided: ReturnType<typeof useClicklore> | undefined;
    const app = createApp({
      setup() {
        actual = useClicklore();
        provided = inject(CLICKLORE_KEY);
        return () => h('div');
      },
    });
    app.use(ClicklorePlugin, config);
    mount(app);

    expect(actual).toEqual(api);
    expect(actual).toBe(provided);
    expect(actual).toBe(app.config.globalProperties.$clicklore);
  });

  it('falls back to the SDK API without the plugin or an injection context', () => {
    let actual: ReturnType<typeof useClicklore> | undefined;
    mount(
      createApp({
        setup() {
          actual = useClicklore();
          return () => h('div');
        },
      }),
    );

    expect(actual).toEqual(api);
    expect(useClicklore()).toBe(actual);
    expect(init).not.toHaveBeenCalled();
  });
});
