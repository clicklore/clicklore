import { readApiError } from './api-error';
import { loginHref } from './login';

export interface ClientApiInit {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  /**
   * A 401 normally means the session ended: go to /login and come back here afterwards. The sign-in
   * form itself turns this off (wrong password is a 401 too).
   */
  redirectOnUnauthorized?: boolean;
}

/** Sends the browser to /login, returning to the current page after signing in. */
export function redirectToLogin(): void {
  window.location.assign(loginHref(`${window.location.pathname}${window.location.search}`));
}

/**
 * Same-origin API call from a client component (forwarded to the API by `app/api/[...path]`).
 * Throws `ApiRequestError` for error responses.
 */
export async function clientApi<T>(path: string, init: ClientApiInit = {}): Promise<T> {
  const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
  const mutation = method !== 'GET' && method !== 'HEAD';
  // The API only accepts JSON mutations (CSRF defence), so always send a JSON body for them.
  const res = await fetch(path, {
    method,
    headers: {
      accept: 'application/json',
      ...(mutation ? { 'content-type': 'application/json' } : {}),
    },
    body: mutation ? JSON.stringify(init.body ?? {}) : undefined,
    credentials: 'same-origin',
    signal: init.signal,
  });
  if (!res.ok) {
    if (res.status === 401 && init.redirectOnUnauthorized !== false) redirectToLogin();
    throw await readApiError(res);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
