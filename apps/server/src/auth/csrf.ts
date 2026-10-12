import type { FastifyInstance } from 'fastify';
import { errorBody } from '../http/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated `/api` routes (on top of SameSite=Lax):
 * - mutations must be JSON, which cross-site forms cannot send without a CORS preflight;
 * - when the browser sends an Origin header it must be the dashboard or the API itself.
 *
 * Matches on the *routed* path (`routeOptions.url`), not the raw URL, so percent-encoded
 * variants such as `/%61pi/...` cannot slip past the check.
 */
export function registerCsrfGuard(app: FastifyInstance, webOrigin: string): void {
  app.addHook('onRequest', async (request, reply) => {
    if (SAFE_METHODS.has(request.method)) return;
    const route = request.routeOptions.url;
    if (route === undefined || !route.startsWith('/api/')) return;
    const contentType = request.headers['content-type'] ?? '';
    if (!contentType.toLowerCase().startsWith('application/json')) {
      return reply
        .status(415)
        .send(errorBody('unsupported_media_type', 'Expected application/json'));
    }
    const origin = request.headers.origin;
    if (origin && origin !== webOrigin && origin !== `${request.protocol}://${request.host}`) {
      return reply.status(403).send(errorBody('bad_origin', 'Cross-origin request rejected'));
    }
  });
}
