import type { ApiError } from '@clicklore/protocol/api';

/** A failed API call: the HTTP status plus the API's `{ error: { code, message } }` body. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/**
 * Reads the error body of a failed API response. Anything else (HTML from a proxy, an empty
 * body) falls back to `http_<status>` and `fallbackMessage`.
 */
export async function readApiError(
  res: Response,
  fallbackMessage = `Request failed (${res.status})`,
): Promise<ApiRequestError> {
  const body = (await res.json().catch(() => null)) as Partial<ApiError> | null;
  const error = body?.error;
  return new ApiRequestError(
    res.status,
    typeof error?.code === 'string' ? error.code : `http_${res.status}`,
    typeof error?.message === 'string' ? error.message : fallbackMessage,
  );
}
