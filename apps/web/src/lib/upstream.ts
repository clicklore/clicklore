import 'server-only';
import type { ApiError } from '@clicklore/protocol/api';
import { API_URL } from './api';

/**
 * Headers that describe one connection rather than the request (RFC 9110 §7.6.1), plus the ones
 * fetch computes itself. Next's internal `x-middleware-*` headers never leave this process.
 */
const SKIP_REQUEST = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'expect',
  'host',
  'content-length',
]);
/**
 * Client-IP and forwarding headers are never passed on: they come from the browser (or are filled
 * in by Next from it) and are trivially spoofed. The API sees this Next server as the client, so
 * with `TRUST_PROXY=false` nobody can pick their own rate-limit bucket through this path. The
 * production topology routes `/api`, `/v1`, `/sdk` and `/stream` around Next (see the Caddyfile),
 * where the proxy in front sets the real client IP.
 */
const FORWARDING =
  /^(?:x-forwarded-.+|forwarded|x-real-ip|x-client-ip|true-client-ip|cf-connecting-ip|fastly-client-ip|x-cluster-client-ip)$/;
/** fetch decodes compressed bodies, so the encoding and length headers no longer apply. */
const SKIP_RESPONSE = new Set([...SKIP_REQUEST, 'content-encoding', 'set-cookie']);

export interface ForwardOptions {
  /** headers to set on the response, e.g. to keep event streams unbuffered */
  responseHeaders?: Record<string, string>;
}

/**
 * Forwards a request to the Clicklore API at `path` (which includes the query string): method,
 * headers (cookie, the browser's own Origin, user agent…), the streamed body and the abort signal
 * go upstream; status, headers (every Set-Cookie included) and the streamed body come back.
 * `CLICKLORE_API_URL` is read at runtime, unlike rewrites in next.config, which freeze it at build.
 */
export async function forwardToApi(
  request: Request,
  path: string,
  options: ForwardOptions = {},
): Promise<Response> {
  const headers = forwardedRequestHeaders(request.headers);
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';

  let upstream: Response;
  try {
    upstream = await fetch(`${API_URL}${path}`, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      signal: request.signal,
      cache: 'no-store',
      redirect: 'manual',
      // Required by Node's fetch when streaming a request body.
      ...(hasBody ? { duplex: 'half' } : {}),
    } as RequestInit);
  } catch {
    // Also reached when the browser went away mid-request; nobody reads the answer then.
    return apiErrorResponse(
      502,
      'api_unreachable',
      'The Clicklore API is not reachable right now.',
    );
  }

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, name) => {
    if (!SKIP_RESPONSE.has(name)) responseHeaders.set(name, value);
  });
  for (const cookie of upstream.headers.getSetCookie())
    responseHeaders.append('set-cookie', cookie);
  for (const [name, value] of Object.entries(options.responseHeaders ?? {})) {
    responseHeaders.set(name, value);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

/** The request headers sent upstream: end-to-end headers minus anything describing the client. */
export function forwardedRequestHeaders(incoming: Headers): Headers {
  const headers = new Headers();
  incoming.forEach((value, name) => {
    if (SKIP_REQUEST.has(name) || name.startsWith('x-middleware-') || FORWARDING.test(name)) return;
    headers.set(name, value);
  });
  return headers;
}

export function apiErrorResponse(status: number, code: string, message: string): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

/** Rebuilds a path from catch-all route segments (Next hands them over decoded). */
export function joinSegments(segments: string[]): string {
  return segments.map(encodeURIComponent).join('/');
}
