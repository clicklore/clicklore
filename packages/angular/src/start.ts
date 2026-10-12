import { init, setRoute } from '@clicklore/browser';
import type { Observable } from 'rxjs';
import type { ClickloreAngularConfig } from './index';
import { type RouteSnapshot, routeTemplate } from './route';

interface ClickloreDependencies {
  isBrowser: boolean;
  router: {
    events: Observable<unknown>;
    routerState: { snapshot: { root: RouteSnapshot } };
  } | null;
  onDestroy: (fn: () => void) => void;
  isNavigationEnd: (event: unknown) => boolean;
}

export function startClicklore(config: ClickloreAngularConfig, deps: ClickloreDependencies): void {
  if (!deps.isBrowser) return;

  const { trackRoutes = true, ...sdkConfig } = config;
  init(sdkConfig);
  const { router } = deps;
  if (!trackRoutes || !router) return;

  const subscription = router.events.subscribe((event) => {
    if (deps.isNavigationEnd(event)) {
      setRoute(routeTemplate(router.routerState.snapshot.root));
    }
  });
  deps.onDestroy(() => subscription.unsubscribe());
}
