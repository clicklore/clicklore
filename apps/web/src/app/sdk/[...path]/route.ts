import { forwardToApi, joinSegments } from '@/lib/upstream';

/** The SDK bundle (`/sdk/clicklore.js`) through the dashboard origin. */
export const dynamic = 'force-dynamic';

async function handler(request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return forwardToApi(request, `/sdk/${joinSegments(path)}${new URL(request.url).search}`);
}

export { handler as GET, handler as HEAD };
