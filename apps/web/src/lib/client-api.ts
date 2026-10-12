/** Same-origin API calls from client components (proxied to the API by Next rewrites). */

export class ClientApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ClientApiError';
  }
}

export async function clientApi<T>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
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
    const payload = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    throw new ClientApiError(
      res.status,
      payload?.error?.code ?? 'api_error',
      payload?.error?.message ?? `Request failed (${res.status})`,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
