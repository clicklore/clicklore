import { clicklore, identify, init, reset, setRoute } from '@clicklore/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type App, createApp, defineComponent, h, inject, nextTick, reactive, ref } from 'vue';
import {
  createMemoryHistory,
  createRouter,
  createWebHashHistory,
  type RouterHistory,
} from 'vue-router';
import * as entry from './index';
import {
  CLICKLORE_KEY,
  ClicklorePlugin,
  type ClickloreUser,
  routeTemplate,
  useClicklore,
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

const config = { projectKey: 'cl_test', host: 'https://ingest.example.com', debug: true };
const mountedApps: App[] = [];
const page = defineComponent({ render: () => h('div') });

function makeRouter(history: RouterHistory = createMemoryHistory()) {
  return createRouter({
    history,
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
  it('initializes with SDK config without the adapter options', async () => {
    const router = makeRouter();
    await router.push('/');
    const app = createApp(page);
    app.use(ClicklorePlugin, { ...config, router, trackRoutes: true, user: null });

    expect(init).toHaveBeenCalledExactlyOnceWith(config);
    expect(app.config.globalProperties.$clicklore).toBe(clicklore);
    expect(app.runWithContext(() => inject(CLICKLORE_KEY))).toBe(clicklore);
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

    await router.push('/projects/43');
    expect(setRoute).toHaveBeenLastCalledWith('/projects/:id');
    expect(setRoute).toHaveBeenCalledTimes(2);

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

  it('can leave route templates to the SDK', async () => {
    const router = makeRouter();
    const afterNavigation = vi.spyOn(router, 'afterEach');
    createApp(page).use(ClicklorePlugin, { ...config, router, trackRoutes: false });
    await router.push('/projects/42');

    expect(init).toHaveBeenCalledOnce();
    expect(afterNavigation).not.toHaveBeenCalled();
    expect(setRoute).not.toHaveBeenCalled();
  });

  it('stops tracking routes when the app unmounts', async () => {
    const router = makeRouter();
    await router.push('/');
    const app = createApp(page)
      .use(router)
      .use(ClicklorePlugin, { ...config, router });
    mount(app);
    await router.isReady();
    mountedApps.splice(0);
    app.unmount();
    vi.mocked(setRoute).mockClear();

    await router.push('/projects/42');
    expect(setRoute).not.toHaveBeenCalled();
  });

  it('does not report hash history routes and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const router = makeRouter(createWebHashHistory());
    createApp(page).use(ClicklorePlugin, { ...config, router });
    await router.push('/projects/42');

    expect(init).toHaveBeenCalledOnce();
    expect(setRoute).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Hash history'));
  });

  it('does nothing during SSR', () => {
    const router = makeRouter();
    const afterNavigation = vi.spyOn(router, 'afterEach');
    const ready = vi.spyOn(router, 'isReady');
    const app = createApp(page);
    const provide = vi.spyOn(app, 'provide');
    vi.stubGlobal('window', undefined);

    app.use(ClicklorePlugin, { ...config, router, user: { id: 'u1' } });

    expect(init).not.toHaveBeenCalled();
    expect(identify).not.toHaveBeenCalled();
    expect(setRoute).not.toHaveBeenCalled();
    expect(afterNavigation).not.toHaveBeenCalled();
    expect(ready).not.toHaveBeenCalled();
    expect(provide).not.toHaveBeenCalled();
    expect(app.config.globalProperties.$clicklore).toBeUndefined();
  });
});

describe('user option', () => {
  it('identifies, re-identifies on trait changes, resets on logout and on switching users', async () => {
    const user = ref<ClickloreUser | null>(null);
    const app = createApp(page).use(ClicklorePlugin, { ...config, user });
    mount(app);
    expect(identify).not.toHaveBeenCalled();

    user.value = { id: 'u1', traits: { plan: 'pro' } };
    await nextTick();
    expect(identify).toHaveBeenCalledExactlyOnceWith('u1', { plan: 'pro' });

    user.value = { id: 'u1', traits: { plan: 'pro' } };
    await nextTick();
    expect(identify).toHaveBeenCalledOnce();

    user.value = { id: 'u1', traits: { plan: 'team' } };
    await nextTick();
    expect(identify).toHaveBeenLastCalledWith('u1', { plan: 'team' });

    user.value = { id: 'u2' };
    await nextTick();
    expect(reset).toHaveBeenCalledOnce();
    expect(identify).toHaveBeenLastCalledWith('u2', undefined);

    user.value = null;
    await nextTick();
    expect(reset).toHaveBeenCalledTimes(2);
  });

  it('accepts getters, follows deep changes, and stops on unmount', async () => {
    const state = reactive({ user: { id: 'u1', traits: { plan: 'pro' } } });
    const app = createApp(page).use(ClicklorePlugin, { ...config, user: () => state.user });
    expect(identify).toHaveBeenCalledExactlyOnceWith('u1', { plan: 'pro' });
    mount(app);

    state.user.traits.plan = 'team';
    await nextTick();
    expect(identify).toHaveBeenLastCalledWith('u1', expect.objectContaining({ plan: 'team' }));

    mountedApps.splice(0);
    app.unmount();
    state.user = { id: 'u2', traits: { plan: 'pro' } };
    await nextTick();
    expect(identify).toHaveBeenCalledTimes(2);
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

    expect(actual).toBe(clicklore);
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

    expect(actual).toBe(clicklore);
    expect(useClicklore()).toBe(actual);
    expect(init).not.toHaveBeenCalled();
  });
});

describe('@clicklore/vue', () => {
  it('re-exports the whole SDK API', async () => {
    const sdk = await vi.importActual<Record<string, unknown>>('@clicklore/browser');
    const exported: Record<string, unknown> = entry;
    for (const name of Object.keys(sdk)) expect(exported, name).toHaveProperty(name);
  });
});
