import { apiErrorResponse, forwardToApi } from '@/lib/upstream';

/**
 * Unbuffered passthrough for the two server-sent event endpoints:
 * `/stream/projects/:id/live/stream` (GET) and `/stream/projects/:id/assistant/ask` (POST), to
 * `/api/…`. Compression or buffering in front of them would hold events back, so responses are
 * marked `no-transform` and `x-accel-buffering: no`. Everything else is a 404: this is not a
 * general proxy (that is `app/api/[...path]`).
 */
export const dynamic = 'force-dynamic';

const ID = /^[1-9]\d{0,15}$/;

const ENDPOINTS: { method: string; matches(path: string[]): boolean }[] = [
  {
    method: 'GET',
    matches: ([a, id, b, c, ...rest]) =>
      a === 'projects' && ID.test(id ?? '') && b === 'live' && c === 'stream' && !rest.length,
  },
  {
    method: 'POST',
    matches: ([a, id, b, c, ...rest]) =>
      a === 'projects' && ID.test(id ?? '') && b === 'assistant' && c === 'ask' && !rest.length,
  },
];

async function handler(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  if (!ENDPOINTS.some((e) => e.method === request.method && e.matches(path))) {
    return apiErrorResponse(404, 'not_found', 'Not found');
  }
  return forwardToApi(request, `/api/${path.join('/')}${new URL(request.url).search}`, {
    responseHeaders: { 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' },
  });
}

export { handler as GET, handler as POST };
