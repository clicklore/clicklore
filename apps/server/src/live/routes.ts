import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http/errors';
import { endEventStream, trackStream } from '../http/streams';
import { accessOf, type ProjectGate } from '../projects/access';
import { LiveCapacityError, type LiveHub, type LiveMessage } from './hub';

export interface LiveDeps {
  hub: LiveHub;
  gate: Pick<ProjectGate, 'stillAllowed'>;
  /** keep-alive comment interval (tests shorten it) */
  pingMs?: number;
}

const PING_MS = 15_000;
/** Session and membership are checked again every this many pings (30 s with the default). */
const RECHECK_EVERY_PINGS = 2;
/** Client reconnect delay advertised to EventSource. */
const RETRY_MS = 3000;
/** A client this far behind (unsent bytes) is dropped; it reconnects and resyncs from a snapshot. */
const MAX_BUFFERED_BYTES = 1024 * 1024;

function frame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Registered inside the project scope (member access).
 * `GET /api/projects/:id/live/stream`: server-sent events, see `LiveSnapshot` in the API contract.
 * `GET /api/projects/:id/live/presence`: `{ presence: LivePresence[], total }`, a cheap poll for badges.
 */
export async function liveRoutes(app: FastifyInstance, deps: LiveDeps): Promise<void> {
  const pingMs = deps.pingMs ?? PING_MS;

  app.get('/api/projects/:id/live/presence', async (request) => {
    const { project } = accessOf(request);
    return deps.hub.presence(project.id);
  });

  app.get('/api/projects/:id/live/stream', async (request, reply) => {
    const access = accessOf(request);
    const { project, user } = access;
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

    // Ended on server shutdown too, so the stream never holds up `app.close()`.
    const untrack = trackStream(reply, () => endEventStream(raw));
    let pings = 0;
    let checking = false;
    const ping = setInterval(() => {
      write(': ping\n\n');
      if (++pings % RECHECK_EVERY_PINGS !== 0 || checking) return;
      // Access was checked at connect; a logout or a removed membership must not keep streaming.
      checking = true;
      deps.gate
        .stillAllowed(request, access)
        .then(
          (allowed) => {
            if (allowed) return;
            request.log.info({ project: project.id }, 'live stream closed: access revoked');
            endEventStream(raw);
          },
          // a failed check (Postgres hiccup) keeps the stream; the next one decides
          (error: unknown) =>
            request.log.warn({ err: error }, 'live stream access re-check failed'),
        )
        .finally(() => {
          checking = false;
        });
    }, pingMs);
    const cleanup = () => {
      clearInterval(ping);
      untrack();
      subscription.close();
    };
    request.raw.once('close', cleanup);
    raw.once('close', cleanup);
    request.log.debug({ project: project.id }, 'live stream opened');
    return reply;
  });
}
