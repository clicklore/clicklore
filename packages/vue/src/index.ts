import {
  type ClickloreConfig,
  group,
  identify,
  init,
  reset,
  setRoute,
  track,
} from '@clicklore/browser';
import { hasInjectionContext, type InjectionKey, inject, type Plugin } from 'vue';
import type { RouteLocationNormalizedLoaded, Router } from 'vue-router';

export interface ClickloreVueOptions extends ClickloreConfig {
  router?: Router;
}

const api = { track, identify, group, reset, setRoute } as const;
export type ClickloreApi = typeof api;

export const CLICKLORE_KEY: InjectionKey<ClickloreApi> = Symbol('clicklore');

export const ClicklorePlugin: Plugin<[ClickloreVueOptions]> = {
  install(app, options) {
    if (typeof window === 'undefined') return;

    const { router, ...config } = options;
    init(config);

    if (router) {
      router.afterEach((to, _from, failure) => {
        if (!failure) setRoute(routeTemplate(to));
      });
      router.isReady().then(
        () => setRoute(routeTemplate(router.currentRoute.value)),
        () => {
          // An aborted initial navigation rejects readiness; afterEach tracks later successes.
        },
      );
    }

    app.provide(CLICKLORE_KEY, api);
    app.config.globalProperties.$clicklore = api;
  },
};

/** Vue Router matched records already contain the full route template. */
export function routeTemplate(route: RouteLocationNormalizedLoaded): string {
  const path = route.matched.at(-1)?.path ?? route.path;
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
}

export function useClicklore(): ClickloreApi {
  return hasInjectionContext() ? inject(CLICKLORE_KEY, api) : api;
}

declare module 'vue' {
  interface ComponentCustomProperties {
    $clicklore: ClickloreApi;
  }
}
