export interface RouteSnapshot {
  routeConfig: { path?: string } | null;
  firstChild: RouteSnapshot | null;
}

/** Preserves router param tokens and skips pathless root and lazy-loaded routes. */
export function routeTemplate(root: RouteSnapshot): string {
  const paths: string[] = [];
  for (let route: RouteSnapshot | null = root; route; route = route.firstChild) {
    const path = route.routeConfig?.path;
    if (path) paths.push(path);
  }
  return `/${paths.join('/')}`;
}
