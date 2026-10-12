import type { ServerResponse } from 'node:http';
import type { FastifyInstance, FastifyReply } from 'fastify';

/**
 * Open long-lived responses (server-sent events), per HTTP server.
 *
 * Fastify's `close()` waits for Node's `server.close()`, which waits for every open connection.
 * A hijacked SSE response never finishes by itself, so an open live or assistant stream would hold
 * shutdown until the kill timer, skipping the onClose hooks and the final writer flush. Streams
 * register how to end themselves; `endStreams` runs from a `preClose` hook.
 */
const open = new WeakMap<object, Set<() => void>>();

/** Registers an open stream; returns the function that unregisters it (call it on close). */
export function trackStream(reply: FastifyReply, end: () => void): () => void {
  const server = reply.server.server;
  let streams = open.get(server);
  if (!streams) {
    streams = new Set();
    open.set(server, streams);
  }
  streams.add(end);
  const registered = streams;
  return () => registered.delete(end);
}

/** Ends every stream open on this app's server; returns how many were open. */
export function endStreams(app: FastifyInstance): number {
  const streams = open.get(app.server);
  if (!streams) return 0;
  const ends = [...streams];
  streams.clear();
  for (const end of ends) {
    try {
      end();
    } catch (error) {
      app.log.warn({ err: error }, 'ending a stream failed');
    }
  }
  return ends.length;
}

/** How long a client that stopped reading may hold its connection after the stream ended. */
const END_GRACE_MS = 1000;

/**
 * Ends an event stream and closes its connection: once ended, a keep-alive socket would otherwise
 * stay open (and keep `server.close()` waiting) until the client hangs up.
 */
export function endEventStream(res: ServerResponse): void {
  const socket = res.socket;
  if (!res.writableEnded) res.end();
  if (!socket || socket.destroyed) return;
  socket.destroySoon();
  setTimeout(() => socket.destroy(), END_GRACE_MS).unref();
}
