import type { NextRequest } from 'next/server';
import { API_URL } from '@/lib/api';

/**
 * Streaming passthrough for server-sent events: `/stream/<path>` -> `${API_URL}/api/<path>`.
 * Rewrites may buffer or compress responses, which breaks SSE; this handler hands the upstream
 * body straight to the browser. Use it for `live/stream` and `assistant/ask`.
 */
export const dynamic = 'force-dynamic';

const FORWARDED_REQUEST_HEADERS = ['cookie', 'content-type', 'accept', 'last-event-id'];

async function proxy(request: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const target = `${API_URL}/api/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`;
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // The API's CSRF guard accepts its own origin or the dashboard's; this request comes from us.
  headers.set('origin', request.nextUrl.origin);

  const upstream = await fetch(target, {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
    signal: request.signal,
    cache: 'no-store',
    // Required by Node's fetch when streaming a request body.
    ...(request.method !== 'GET' && request.method !== 'HEAD' ? { duplex: 'half' } : {}),
  } as RequestInit);

  const responseHeaders = new Headers({
    'content-type': upstream.headers.get('content-type') ?? 'text/plain',
    'cache-control': 'no-cache, no-transform',
    'x-accel-buffering': 'no',
  });
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { proxy as GET, proxy as POST };
