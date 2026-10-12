import { randomUUID } from 'node:crypto';
import type { Batch } from '@clicklore/protocol';
import type { LiveEvent, LiveSnapshot, Project, ProjectsResponse } from '@clicklore/protocol/api';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, closeServices, createServices, type Services } from '../app';
import { loadConfig } from '../config';
import { runMigrations } from '../migrations';
import { integrationInfra } from '../testing/infra';

/**
 * Real socket (SSE can't go through `app.inject`): subscribe to the live stream, ingest a batch
 * over HTTP and read the event back. Skipped when the local infra is down.
 */

const config = { ...loadConfig(), logLevel: 'silent' as const };
const reachable = await integrationInfra(config);

interface Frame {
  event: string;
  data: unknown;
}

/** Minimal SSE reader over fetch: yields parsed frames, ignores comments. */
async function* frames(body: ReadableStream<Uint8Array>): AsyncGenerator<Frame> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end = buffer.indexOf('\n\n');
    while (end >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      end = buffer.indexOf('\n\n');
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7);
        else if (line.startsWith('data: ')) data.push(line.slice(6));
      }
      if (data.length > 0) yield { event, data: JSON.parse(data.join('\n')) };
    }
  }
}

async function nextFrame(iter: AsyncGenerator<Frame>, event: string, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { value, done } = await Promise.race([
      iter.next(),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`timed out waiting for ${event}`)),
          deadline - Date.now(),
        ),
      ),
    ]);
    if (done) throw new Error('stream ended');
    if (value.event === event) return value.data;
  }
  throw new Error(`timed out waiting for ${event}`);
}

describe.skipIf(!reachable)('live stream (integration)', () => {
  let services: Services;
  let app: FastifyInstance;
  let base: string;
  let cookie: string;
  let project: Project;

  beforeAll(async () => {
    services = createServices(config);
    await runMigrations(services.pg, services.ch);
    app = await buildApp(config, services);
    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('no port');
    base = `http://127.0.0.1:${address.port}`;
    const signup = await fetch(`${base}/api/auth/signup`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: config.webOrigin },
      body: JSON.stringify({
        name: 'Live Test',
        email: `live-${randomUUID()}@example.com`,
        password: 'integration-pass',
      }),
    });
    expect(signup.status).toBe(201);
    cookie = (signup.headers.get('set-cookie') ?? '').split(';')[0]!;
    const projects = (await (
      await fetch(`${base}/api/projects`, { headers: { cookie } })
    ).json()) as ProjectsResponse;
    project = projects.projects[0]!;
  });

  afterAll(async () => {
    await app?.close();
    if (services) await closeServices(services);
  });

  it('requires a session', async () => {
    const res = await fetch(`${base}/api/projects/${project.id}/live/stream`);
    expect(res.status).toBe(401);
  });

  it('streams a snapshot, then events ingested after subscribing', async () => {
    const controller = new AbortController();
    const res = await fetch(`${base}/api/projects/${project.id}/live/stream`, {
      headers: { cookie, accept: 'text/event-stream' },
      signal: controller.signal,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const iter = frames(res.body!);
    const snapshot = (await nextFrame(iter, 'snapshot')) as LiveSnapshot;
    expect(snapshot.events).toEqual([]);

    const now = Date.now();
    const batch: Batch = {
      v: 1,
      sdk: 'web/test',
      at: now,
      a: randomUUID(),
      s: randomUUID(),
      u: 'jane',
      ut: { name: 'Jane Cooper' },
      el: [
        {
          id: 'live1',
          k: 'button',
          tag: 'button',
          l: 'Export CSV',
          c: 'Toolbar',
          s: 'src/Toolbar.tsx:9',
        },
      ],
      e: [
        { t: 'pv', ts: now, p: '/reports', pa: '/reports' },
        { t: 'im', ts: now + 1, p: '/reports', els: ['live1'] },
        { t: 'ck', ts: now + 2, p: '/reports', el: 'live1' },
        { t: 'rc', ts: now + 3, p: '/reports', el: 'live1', n: 5 },
      ],
    };
    const ingest = await fetch(`${base}/v1/b?k=${project.key}`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=UTF-8', origin: 'http://localhost:7003' },
      body: JSON.stringify(batch),
    });
    expect(ingest.status).toBe(204);

    const { events } = (await nextFrame(iter, 'events')) as { events: LiveEvent[] };
    expect(events.map((e) => e.type)).toEqual(['pageview', 'click', 'rage_click']);
    expect(events[1]).toMatchObject({
      category: 'interaction',
      personId: 'jane',
      personName: 'Jane Cooper',
      route: '/reports',
      element: { label: 'Export CSV', component: 'Toolbar', source: 'src/Toolbar.tsx:9' },
    });
    expect(events[2]?.detail).toBe('5 rapid clicks');

    const { presence } = (await nextFrame(iter, 'presence')) as LiveSnapshot;
    const polled = (await (
      await fetch(`${base}/api/projects/${project.id}/live/presence`, { headers: { cookie } })
    ).json()) as LiveSnapshot;
    expect(polled.presence.map((p) => p.personId)).toContain('jane');
    expect(presence[0]).toMatchObject({
      personName: 'Jane Cooper',
      lastAction: 'rage-clicked Export CSV',
    });
    controller.abort();
  });
});

describe.skipIf(!reachable)('shutdown with an open live stream (integration)', () => {
  it('app.close() resolves instead of waiting for the stream', async () => {
    const services = createServices(config);
    await runMigrations(services.pg, services.ch);
    const app = await buildApp(config, services);
    try {
      await app.listen({ host: '127.0.0.1', port: 0 });
      const address = app.server.address();
      if (!address || typeof address === 'string') throw new Error('no port');
      const base = `http://127.0.0.1:${address.port}`;
      const signup = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: config.webOrigin },
        body: JSON.stringify({
          name: 'Shutdown Test',
          email: `shutdown-${randomUUID()}@example.com`,
          password: 'integration-pass',
        }),
      });
      const cookie = (signup.headers.get('set-cookie') ?? '').split(';')[0]!;
      const { projects } = (await (
        await fetch(`${base}/api/projects`, { headers: { cookie } })
      ).json()) as ProjectsResponse;
      const res = await fetch(`${base}/api/projects/${projects[0]!.id}/live/stream`, {
        headers: { cookie },
      });
      const iter = frames(res.body!);
      await nextFrame(iter, 'snapshot');
      const drained = (async () => {
        try {
          for await (const _ of iter);
        } catch {
          // the connection is closed right after the stream ends
        }
      })();

      const started = Date.now();
      await Promise.race([
        app.close(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('close hung')), 5000)),
      ]);
      expect(Date.now() - started).toBeLessThan(3000);
      await drained;
    } finally {
      await closeServices(services);
    }
  });
});
