import type { FastifyReply } from 'fastify';
import { endEventStream, trackStream } from '../http/streams';

const HEARTBEAT_MS = 15_000;

export interface SseStream {
  /** aborts when the client disconnects */
  signal: AbortSignal;
  send(event: string, data: unknown): void;
  close(): void;
}

/**
 * Takes over the response for server-sent events. The connection is closed by `close()` or by
 * the client; `signal` aborts in the latter case so upstream work (model calls) stops too.
 */
export function openSse(reply: FastifyReply): SseStream {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.flushHeaders();

  const controller = new AbortController();
  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);
  heartbeat.unref();
  // Server shutdown: stop the work behind the stream (model calls) and close the connection.
  const untrack = trackStream(reply, () => {
    controller.abort();
    clearInterval(heartbeat);
    endEventStream(res);
  });
  // ServerResponse 'close' also fires after a normal end; only an early close is a disconnect.
  res.on('close', () => {
    untrack();
    clearInterval(heartbeat);
    if (!res.writableEnded) controller.abort();
  });

  return {
    signal: controller.signal,
    send(event, data) {
      if (res.writableEnded || controller.signal.aborted) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    close() {
      clearInterval(heartbeat);
      if (!res.writableEnded) res.end();
    },
  };
}

const DELTA_FLUSH_MS = 40;
const DELTA_FLUSH_CHARS = 120;

/**
 * Batches small text deltas (one per model token) into fewer SSE events. Call `flush()` before
 * sending any other event so ordering is preserved.
 */
export class DeltaBuffer {
  private text = '';
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly sendText: (text: string) => void) {}

  push(text: string): void {
    this.text += text;
    if (this.text.length >= DELTA_FLUSH_CHARS) this.flush();
    else this.timer ??= setTimeout(() => this.flush(), DELTA_FLUSH_MS);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.text) return;
    const text = this.text;
    this.text = '';
    this.sendText(text);
  }
}
