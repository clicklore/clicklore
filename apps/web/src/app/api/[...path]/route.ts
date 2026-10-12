import { forwardToApi, joinSegments } from '@/lib/upstream';

/**
 * `/api/*` from the browser (client components, sign-in) -> the Clicklore API, cookies both ways.
 * A route handler rather than a rewrite so `CLICKLORE_API_URL` is read at runtime.
 */
export const dynamic = 'force-dynamic';

async function handler(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return forwardToApi(request, `/api/${joinSegments(path)}${new URL(request.url).search}`);
}

export {
  handler as DELETE,
  handler as GET,
  handler as HEAD,
  handler as OPTIONS,
  handler as PATCH,
  handler as POST,
  handler as PUT,
};
