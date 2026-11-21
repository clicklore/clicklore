import {
  type ClickloreApi,
  type ClickloreConfig,
  clicklore,
  identify,
  init,
  reset,
  setRoute,
} from '@clicklore/browser';
import {
  type App,
  hasInjectionContext,
  type InjectionKey,
  inject,
  type MaybeRefOrGetter,
  type Plugin,
  toValue,
  watch,
} from 'vue';

// The whole SDK API, so apps import from one package and share one SDK instance.
export * from '@clicklore/browser';

interface RouteLike {
  readonly path: string;
  readonly matched: readonly { readonly path: string }[];
}

// Keep Vue Router optional in the published declarations.
interface RouterLike {
  readonly options: { readonly history: { readonly base: string } };
  readonly currentRoute: { readonly value: RouteLike };
  afterEach(guard: (to: RouteLike, from: unknown, failure?: unknown) => void): () => void;
  isReady(): Promise<void>;
}

export interface ClickloreUser {
  id: string;
  traits?: Record<string, unknown>;
}

export interface ClickloreVueOptions extends ClickloreConfig {
  /** Vue Router instance; successful navigations report templates such as `/projects/:id`. */
  router?: RouterLike;
  /** Report route templates from `router`. Default `true`. */
  trackRoutes?: boolean;
  /**
   * The signed-in user as a ref, computed or getter, kept in sync: a user is identified, `null`
   * after a user calls `reset()` (logout), and switching users resets first.
   */
  user?: MaybeRefOrGetter<ClickloreUser | null | undefined>;
}

export const CLICKLORE_KEY: InjectionKey<ClickloreApi> = Symbol('clicklore');

// Bundlers replace `process.env.NODE_ENV`; this package doesn't load Node's types.
declare const process: { env: { NODE_ENV?: string } };

function isDev(): boolean {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    // No bundler replaced it, so there is no way to tell.
    return false;
  }
}

/** Vue Router matched records already contain the full route template. */
export function routeTemplate(route: RouteLike): string {
  const path = route.matched.at(-1)?.path ?? route.path;
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

function trackRoutes(app: App, router: RouterLike): void {
  // The SDK keys pages on `location.pathname`, which hash history never changes.
  if (router.options.history.base.includes('#')) {
    if (isDev()) {
      console.warn(
        '[clicklore] Hash history is not supported yet; route templates are not reported.',
      );
    }
    return;
  }
  const stop = router.afterEach((to, _from, failure) => {
    if (!failure) setRoute(routeTemplate(to));
  });
  router.isReady().then(
    () => setRoute(routeTemplate(router.currentRoute.value)),
    () => {
      // An aborted initial navigation rejects readiness; afterEach tracks later successes.
    },
  );
  // Vue 3.5+; older apps keep the hook until the page goes away.
  app.onUnmount?.(stop);
}

/** Traits by value; values JSON can't encode (BigInt, cycles) fall back to the reference. */
function traitsKey(traits: Record<string, unknown> | undefined): unknown {
  if (!traits) return '';
  try {
    return JSON.stringify(traits);
  } catch {
    return traits;
  }
}

function syncUser(app: App, source: MaybeRefOrGetter<ClickloreUser | null | undefined>): void {
  let last: { id: string | null; key: unknown } = { id: null, key: '' };
  const stop = watch(
    () => toValue(source),
    (user) => {
      const id = user?.id ?? null;
      const key = traitsKey(user?.traits);
      if (id === last.id && key === last.key) return;
      if (last.id && last.id !== id) reset();
      if (id) identify(id, user?.traits);
      last = { id, key };
    },
    { immediate: true, deep: true },
  );
  app.onUnmount?.(stop);
}

export const ClicklorePlugin: Plugin<[ClickloreVueOptions]> = {
  install(app, options) {
    if (typeof window === 'undefined') return;

    const { router, trackRoutes: track = true, user, ...config } = options;
    init(config);
    if (router && track) trackRoutes(app, router);
    if (user !== undefined) syncUser(app, user);

    app.provide(CLICKLORE_KEY, clicklore);
    app.config.globalProperties.$clicklore = clicklore;
  },
};

export function useClicklore(): ClickloreApi {
  return hasInjectionContext() ? inject(CLICKLORE_KEY, clicklore) : clicklore;
}

declare module 'vue' {
  interface ComponentCustomProperties {
    $clicklore: ClickloreApi;
  }
}
