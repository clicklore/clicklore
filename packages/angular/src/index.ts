import { isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  type EnvironmentProviders,
  InjectionToken,
  inject,
  makeEnvironmentProviders,
  PLATFORM_ID,
  provideAppInitializer,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { type ClickloreConfig, group, identify, reset, setRoute, track } from '@clicklore/browser';
import { startClicklore } from './start';

export { routeTemplate } from './route';

const api = { track, identify, group, reset, setRoute } as const;
export type ClickloreApi = typeof api;

export const CLICKLORE = new InjectionToken<ClickloreApi>('clicklore', {
  providedIn: 'root',
  factory: () => api,
});

export interface ClickloreAngularConfig extends ClickloreConfig {
  trackRoutes?: boolean;
}

export function isNavigationEnd(event: unknown): event is NavigationEnd {
  return event instanceof NavigationEnd;
}

export function provideClicklore(config: ClickloreAngularConfig): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideAppInitializer(() => {
      if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

      startClicklore(config, {
        isBrowser: true,
        router: config.trackRoutes === false ? null : inject(Router, { optional: true }),
        onDestroy: (fn) => inject(DestroyRef).onDestroy(fn),
        isNavigationEnd,
      });
    }),
  ]);
}
