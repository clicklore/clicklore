import { forwardToApi, joinSegments } from '@/lib/upstream';

/**
 * Ingest (`/v1/b`) through the dashboard origin, for apps whose snippet points at the dashboard
 * instead of the API host. The page's Origin and User-Agent are forwarded for the API's checks.
 */
export const dynamic = 'force-dynamic';

async function handler(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return forwardToApi(request, `/v1/${joinSegments(path)}${new URL(request.url).search}`);
}

export { handler as GET, handler as OPTIONS, handler as POST };
