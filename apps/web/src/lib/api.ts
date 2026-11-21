import 'server-only';
import { headers } from 'next/headers';
import { notFound, redirect, unstable_rethrow } from 'next/navigation';
import { readApiError } from './api-error';
import { loginHref, PATH_HEADER } from './login';

/** Base URL of the Clicklore API as seen from the Next.js server (read at runtime). */
export const API_URL = process.env.CLICKLORE_API_URL ?? 'http://localhost:7001';

const HOST = /^[a-z0-9.-]+(?::\d{1,5})?$|^\[[0-9a-f:.]+\](?::\d{1,5})?$/i;

/**
 * Base URL that install snippets point browsers at (`/sdk/clicklore.js`, `/v1/b`):
 * `CLICKLORE_PUBLIC_URL` when set, otherwise the dashboard's own origin as the browser reached it,
 * since the dashboard serves `/sdk` and `/v1` on its origin (itself, or via the reverse proxy).
 * Never `CLICKLORE_API_URL`: that is the server-side address (e.g. `http://server:7001` in Docker),
 * which browsers cannot reach.
 */
export async function publicApiUrl(): Promise<string> {
  const configured = process.env.CLICKLORE_PUBLIC_URL?.trim().replace(/\/+$/, '');
  if (configured) return configured;
  const incoming = await headers();
  // A proxy in front (Caddy) sets X-Forwarded-Host/Proto; Next fills them in when serving directly.
  const host = firstValue(incoming.get('x-forwarded-host')) ?? firstValue(incoming.get('host'));
  const proto = firstValue(incoming.get('x-forwarded-proto')) === 'https' ? 'https' : 'http';
  return host && HOST.test(host) ? `${proto}://${host}` : API_URL;
}

function firstValue(header: string | null): string | undefined {
  return header?.split(',')[0]?.trim() || undefined;
}

type QueryValue = string | number | boolean | null | undefined;

export interface ApiFetchInit extends Omit<RequestInit, 'body'> {
  query?: Record<string, QueryValue>;
  body?: unknown;
}

export function withQuery(path: string, query?: Record<string, QueryValue>): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/**
 * Calls the API from a Server Component / Server Action with the user's cookie. A 401 redirects to
 * /login (back to the current page afterwards); everything else is left to the caller.
 */
async function request(path: string, init: ApiFetchInit): Promise<Response> {
  const { query, body, headers: extraHeaders, ...rest } = init;
  const incoming = await headers();
  const cookie = incoming.get('cookie');
  const res = await fetch(`${API_URL}${withQuery(path, query)}`, {
    ...rest,
    cache: 'no-store',
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(cookie ? { cookie } : {}),
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401) redirect(loginHref(incoming.get(PATH_HEADER)));
  return res;
}

/** JSON body of a successful response (`undefined` for 204). */
async function json<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** API call that must succeed: 404 renders the closest not-found boundary, other errors throw. */
export async function apiFetch<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
  const res = await request(path, init);
  if (res.status === 404) notFound();
  if (!res.ok) throw await readApiError(res, `API request failed (${res.status})`);
  return json<T>(res);
}

/**
 * Like `apiFetch`, but resolves to null instead of throwing or rendering not-found when the API
 * can't answer (feature disabled, endpoint not deployed yet, transient error). 401 still redirects.
 */
export async function apiFetchOptional<T>(
  path: string,
  init: ApiFetchInit = {},
): Promise<T | null> {
  try {
    const res = await request(path, init);
    return res.ok ? await json<T>(res) : null;
  } catch (error) {
    // redirect() and friends work by throwing; let them through.
    unstable_rethrow(error);
    return null;
  }
}
