import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { registerErrorHandler } from '../http/errors';
import { endStreams } from '../http/streams';
import { type ProjectGate, type RequestProjectAccess, useProjectGate } from '../projects/access';
import { LiveHub } from './hub';
import { liveRoutes } from './routes';
import type { LiveSource } from './source';

const access: RequestProjectAccess = {
  project: {
    id: 1,
    workspaceId: 'w',
    role: 'member',
    name: 'P',
    key: 'k',
    allowedOrigins: [],
    createdAt: '',
  },
  role: 'member',
  user: { id: 'u1', email: 'u1@example.com', name: 'U' },
};

const source: LiveSource = {
  recent: async () => [],
  presence: async () => ({ presence: [], total: 0 }),
  toLiveEvents: async () => [],
};

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** The live routes behind a gate that allows access while `allowed()` says so. */
async function start(allowed: () => boolean): Promise<string> {
  const gate: Pick<ProjectGate, 'check' | 'stillAllowed'> = {
    check: async () => access,
    stillAllowed: async () => allowed(),
  };
  const hub = new LiveHub(source, null);
  const instance = Fastify();
  app = instance;
  registerErrorHandler(instance);
  instance.addHook('preClose', async () => {
    endStreams(instance);
  });
  instance.addHook('onClose', async () => hub.close());
  await instance.register(async (scope) => {
    useProjectGate(scope, gate);
    await liveRoutes(scope, { hub, gate, pingMs: 20 });
  });
  await instance.listen({ host: '127.0.0.1', port: 0 });
  const address = instance.server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return `http://127.0.0.1:${address.port}/api/projects/1/live/stream`;
}

/** Reads the stream until it ends; rejects after `timeoutMs`. */
async function readToEnd(body: ReadableStream<Uint8Array>, timeoutMs: number): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  const read = (async () => {
    try {
      for await (const chunk of body) text += decoder.decode(chunk, { stream: true });
    } catch {
      // a connection cut after the end is still the end of the stream
    }
    return text;
  })();
  return Promise.race([
    read,
    new Promise<string>((_, reject) =>
      setTimeout(() => reject(new Error('stream still open')), timeoutMs),
    ),
  ]);
}

describe('live stream', () => {
  it('lets app.close() finish while a stream is open', async () => {
    const url = await start(() => true);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    const ended = readToEnd(res.body!, 3000);
    const started = Date.now();
    await app?.close();
    app = undefined;
    expect(Date.now() - started).toBeLessThan(2000);
    expect(await ended).toContain('event: snapshot');
  });

  it('closes the stream once access is revoked', async () => {
    let allowed = true;
    const url = await start(() => allowed);
    const res = await fetch(url);
    const ended = readToEnd(res.body!, 3000);
    allowed = false;
    // re-checked every 2 pings (40 ms here)
    expect(await ended).toContain(': ping');
  });
});
