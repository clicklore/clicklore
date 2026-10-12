import 'server-only';
import { headers } from 'next/headers';
import { notFound, redirect, unstable_rethrow } from 'next/navigation';
import { readApiError } from './api-error';
import { loginHref, PATH_HEADER } from './login';

/** Base URL of the Clicklore API as seen from the Next.js server (read at runtime). */
export const API_URL = process.env.CLICKLORE_API_URL ?? 'http://localhost:7001';

/** Public ingest host used in install snippets (what browsers will call). */
export const PUBLIC_API_URL = process.env.CLICKLORE_PUBLIC_URL ?? API_URL;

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
