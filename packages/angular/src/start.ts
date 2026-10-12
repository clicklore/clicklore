import { NavigationEnd } from '@angular/router';
import { identify, reset, setRoute } from '@clicklore/browser';
import type { Observable } from 'rxjs';
import type { ClickloreUser } from './index';
import { type RouteSnapshot, routeTemplate } from './route';

/** The parts of Angular's Router that route tracking reads. */
export interface RouterLike {
  events: Observable<unknown>;
  routerState: { snapshot: { root: RouteSnapshot } };
}

/** Reports the route template after every completed navigation until `onDestroy` fires. */
export function trackRoutes(router: RouterLike, onDestroy: (fn: () => void) => void): void {
  const subscription = router.events.subscribe((event) => {
    if (event instanceof NavigationEnd) {
      setRoute(routeTemplate(router.routerState.snapshot.root));
    }
  });
  onDestroy(() => subscription.unsubscribe());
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

/**
 * Returns a function to call with every user value: it identifies new users and trait changes,
 * resets when the user goes away, and resets before identifying a different user.
 */
export function userSync(): (user: ClickloreUser | null | undefined) => void {
  let last: { id: string | null; key: unknown } = { id: null, key: '' };
  return (user) => {
    const id = user?.id ?? null;
    const key = traitsKey(user?.traits);
    if (id === last.id && key === last.key) return;
    if (last.id && last.id !== id) reset();
    if (id) identify(id, user?.traits);
    last = { id, key };
  };
}
