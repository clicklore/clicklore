/** Request header set by `src/proxy.ts`: the page being rendered, for `/login?next=`. */
export const PATH_HEADER = 'x-clicklore-path';

const ORIGIN = 'http://clicklore.invalid';

/**
 * A `?next=` redirect target, only if it is a path on this site: one leading slash, no scheme or
 * host (`//evil.com`, `/\evil.com` and tab/newline tricks all change the origin and are rejected).
 */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value?.startsWith('/')) return null;
  let url: URL;
  try {
    url = new URL(value, ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== ORIGIN || url.pathname.startsWith('//')) return null;
  if (url.pathname === '/login' || url.pathname === '/signup') return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The sign-in page, returning to `path` (when it is a safe, non-root path) afterwards. */
export function loginHref(path: string | null | undefined): string {
  const next = safeNextPath(path);
  return next && next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login';
}
