import type { FastifyInstance } from 'fastify';
import type { Authenticator } from '../auth/authenticator';
import { HttpError } from '../http/errors';
import type { RequireProjectAccess } from '../projects/access';
import { LiveCapacityError, type LiveHub, type LiveMessage } from './hub';

export interface LiveDeps {
  hub: LiveHub;
  authenticator: Authenticator;
  requireProjectAccess: RequireProjectAccess;
}

const PING_MS = 15_000;
/** Client reconnect delay advertised to EventSource. */
const RETRY_MS = 3000;
/** A client this far behind (unsent bytes) is dropped; it reconnects and resyncs from a snapshot. */
const MAX_BUFFERED_BYTES = 1024 * 1024;

function frame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * `GET /api/projects/:id/live/stream`: server-sent events, see `LiveSnapshot` in the API contract.
 * `GET /api/projects/:id/live/presence`: `{ presence: LivePresence[] }`, a cheap poll for badges.
 */
export async function liveRoutes(app: FastifyInstance, deps: LiveDeps): Promise<void> {
  app.get('/api/projects/:id/live/presence', async (request, reply) => {
    const { project } = await deps.requireProjectAccess(request, reply);
    return { presence: await deps.hub.presence(project.id) };
  });

  app.get('/api/projects/:id/live/stream', async (request, reply) => {
    const { project } = await deps.requireProjectAccess(request, reply);
    const user = await deps.authenticator.requireUser(request, reply);
    const raw = reply.raw;

    const write = (chunk: string) => {
      if (raw.destroyed || raw.writableEnded) return;
      if (raw.writableLength > MAX_BUFFERED_BYTES) {
        raw.destroy();
        return;
      }
      raw.write(chunk);
    };
    const sink = (message: LiveMessage) => write(frame(message.event, message.data));

    let subscription: Awaited<ReturnType<LiveHub['subscribe']>>;
    try {
      subscription = await deps.hub.subscribe(project.id, user.id, sink);
    } catch (error) {
      if (error instanceof LiveCapacityError) {
        throw new HttpError(429, 'too_many_streams', error.message);
      }
      throw error;
    }
    if (request.raw.destroyed) {
      subscription.close();
      return reply;
    }

    // From here on we own the socket: no Fastify serialisation, hooks or timeouts.
    reply.hijack();
    raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
      connection: 'keep-alive',
    });
    write(`retry: ${RETRY_MS}\n\n`);
    write(frame('snapshot', subscription.snapshot));
    subscription.start();

    const ping = setInterval(() => write(': ping\n\n'), PING_MS);
    const cleanup = () => {
      clearInterval(ping);
      subscription.close();
    };
    request.raw.once('close', cleanup);
    raw.once('close', cleanup);
    request.log.debug({ project: project.id }, 'live stream opened');
    return reply;
  });
}
