import { HashLocationStrategy, isPlatformBrowser, LocationStrategy } from '@angular/common';
import {
  DestroyRef,
  type EnvironmentProviders,
  effect,
  InjectionToken,
  inject,
  isDevMode,
  makeEnvironmentProviders,
  NgZone,
  PLATFORM_ID,
  provideAppInitializer,
  type Signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { type ClickloreApi, type ClickloreConfig, clicklore, init } from '@clicklore/browser';
import { trackRoutes, userSync } from './start';

// The whole SDK API, so apps import from one package and share one SDK instance.
export * from '@clicklore/browser';
export { routeTemplate } from './route';

export const CLICKLORE: InjectionToken<ClickloreApi> = new InjectionToken('clicklore', {
  providedIn: 'root',
  factory: () => clicklore,
});

export interface ClickloreUser {
  id: string;
  traits?: Record<string, unknown>;
}

export interface ClickloreAngularConfig extends ClickloreConfig {
  /** Report route templates such as `/projects/:id` from the Router. Default `true`. */
  trackRoutes?: boolean;
  /**
   * The signed-in user, kept in sync: a user is identified, `null` after a user calls `reset()`
   * (logout), and switching users resets first. Called once in an injection context, so it can
   * read your auth state: `user: () => inject(AuthService).user`.
   */
  user?: () => Signal<ClickloreUser | null | undefined>;
}

export function provideClicklore(config: ClickloreAngularConfig): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideAppInitializer(() => {
      if (!isPlatformBrowser(inject(PLATFORM_ID))) return;

      const { trackRoutes: track = true, user, ...sdkConfig } = config;
      inject(NgZone).runOutsideAngular(() => init(sdkConfig));

      const router = track ? inject(Router, { optional: true }) : null;
      if (router && inject(LocationStrategy) instanceof HashLocationStrategy) {
        // The SDK keys pages on `location.pathname`, which hash routing never changes.
        if (isDevMode()) {
          console.warn(
            '[clicklore] withHashLocation() is not supported yet; route templates are not reported.',
          );
        }
      } else if (router) {
        const destroyRef = inject(DestroyRef);
        trackRoutes(router, (fn) => destroyRef.onDestroy(fn));
      }

      if (user) {
        const current = user();
        const sync = userSync();
        effect(() => sync(current()));
      }
    }),
  ]);
}
