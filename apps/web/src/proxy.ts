import { type NextRequest, NextResponse } from 'next/server';
import { PATH_HEADER } from '@/lib/login';

/**
 * Tells Server Components which page is being rendered (`x-clicklore-path`), so an expired session
 * redirects to `/login?next=<that page>` (see `apiFetch`). A client-sent value is overwritten.
 */
export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const query = new URLSearchParams(searchParams);
  query.delete('_rsc'); // Next's cache-busting param on client navigations
  const qs = query.toString();
  const headers = new Headers(request.headers);
  headers.set(PATH_HEADER, qs ? `${pathname}?${qs}` : pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Pages only: not the API/stream passthroughs, Next internals or static files.
  matcher: ['/((?!api/|v1/|sdk/|stream/|_next/|icon\\.svg|favicon\\.ico|login|signup).*)'],
};
