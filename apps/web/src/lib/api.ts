import { headers } from 'next/headers';
import { notFound, redirect, unstable_rethrow } from 'next/navigation';

/** Base URL of the Clicklore API as seen from the Next.js server. */
export const API_URL = process.env.CLICKLORE_API_URL ?? 'http://localhost:7001';

/** Public ingest host used in install snippets (what browsers will call). */
export const PUBLIC_API_URL = process.env.CLICKLORE_PUBLIC_URL ?? API_URL;

type QueryValue = string | number | boolean | null | undefined;

export interface ApiFetchInit extends Omit<RequestInit, 'body'> {
  query?: Record<string, QueryValue>;
  body?: unknown;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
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
 * Fetches the Clicklore API from a Server Component / Server Action, forwarding the user's cookie.
 * 401 redirects to /login, 404 renders the closest not-found boundary.
 */
export async function apiFetch<T>(path: string, init: ApiFetchInit = {}): Promise<T> {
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

  if (res.status === 401) redirect('/login');
  if (res.status === 404) notFound();
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    throw new ApiError(
      res.status,
      payload?.error?.code ?? 'api_error',
      payload?.error?.message ?? `API request failed (${res.status})`,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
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
    const { query, ...rest } = init;
    const incoming = await headers();
    const cookie = incoming.get('cookie');
    const res = await fetch(`${API_URL}${withQuery(path, query)}`, {
      ...rest,
      body: undefined,
      cache: 'no-store',
      headers: { accept: 'application/json', ...(cookie ? { cookie } : {}) },
    });
    if (res.status === 401) redirect('/login');
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (error) {
    // redirect() and friends work by throwing; let them through.
    unstable_rethrow(error);
    return null;
  }
}
