'use client';

import { setRoute } from '@clicklore/browser';
import { useEffect } from 'react';
import {
  createRoutesFromChildren,
  matchRoutes,
  type RouteObject,
  Routes,
  type RoutesProps,
  useHref,
  useLocation,
} from 'react-router';

/** Joins the paths of matched routes: `/projects` + `:id` -> `/projects/:id`. */
export function routeTemplate(matches: ReadonlyArray<{ route: { path?: string } }>): string {
  let template = '';
  for (const { route } of matches) {
    if (!route.path) continue;
    // Absolute child paths repeat their parents' paths.
    template = route.path.startsWith('/') ? route.path : `${template}/${route.path}`;
  }
  return template.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1') || '/';
}

// Bundlers replace `process.env.NODE_ENV`; this package doesn't load Node's types.
declare const process: { env: { NODE_ENV?: string } };

let warned = false;

function isDev(): boolean {
  try {
    return process.env.NODE_ENV !== 'production';
  } catch {
    // No bundler replaced it, so there is no way to tell.
    return false;
  }
}

/**
 * Reports the pattern of the route matching the current location (`/projects/:id`) for a route
 * config, e.g. the one passed to `createBrowserRouter`. Call it once, in a component that stays
 * mounted such as the root route's layout.
 */
export function useClickloreRoutes(routes: RouteObject[]): void {
  const { pathname } = useLocation();
  // The basename (`/` without one); `#/` under a HashRouter.
  const base = useHref('/');
  const matches = matchRoutes(routes, pathname);
  const template = matches ? routeTemplate(matches) : null;

  // Once per path, not per template: the SDK applies a template to the path it was set on, so
  // `/projects/1` -> `/projects/2` needs the same template again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname re-runs the effect on purpose
  useEffect(() => {
    if (!template) return;
    if (base.includes('#')) {
      // The SDK keys pages on `location.pathname`, which hash routing never changes.
      if (isDev() && !warned) {
        warned = true;
        console.warn(
          '[clicklore] Hash routing is not supported yet; route templates are not reported.',
        );
      }
      return;
    }
    const prefix = base.endsWith('/') ? base.slice(0, -1) : base;
    setRoute(template === '/' ? prefix || '/' : `${prefix}${template}`);
  }, [base, pathname, template]);
}

/**
 * Drop-in for `<Routes>` that also reports the matched route pattern, so pages are grouped by
 * route (`/projects/:id`) instead of by guessed path segments.
 */
export function ClickloreRoutes({ children, location }: RoutesProps) {
  useClickloreRoutes(createRoutesFromChildren(children));
  return <Routes location={location}>{children}</Routes>;
}
