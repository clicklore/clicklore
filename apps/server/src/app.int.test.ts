import { randomUUID } from 'node:crypto';
import type { Batch, WireEvent } from '@clicklore/protocol';
import type {
  ElementsResponse,
  MeResponse,
  OverviewResponse,
  Project,
  ProjectsResponse,
  SessionDetailResponse,
} from '@clicklore/protocol/api';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AppOptions, buildApp, closeServices, createServices, type Services } from './app';
import { select } from './clickhouse/client';
import type { EventRow } from './clickhouse/rows';
import { InsertRejectedError } from './clickhouse/writer';
import { loadConfig } from './config';
import { memberships } from './db/schema';
import { IngestService } from './ingest/service';
import { TokenBuckets } from './lib/token-bucket';
import { runMigrations } from './migrations';
import { integrationInfra } from './testing/infra';

/**
 * End-to-end through the HTTP layer against the local infra (`pnpm infra:up`), using
 * `app.inject` (no port is opened). Skipped automatically when ClickHouse or Postgres are down.
 */

const config = { ...loadConfig(), logLevel: 'silent' as const };
const reachable = await integrationInfra(config);

type Response = LightMyRequestResponse;

interface Harness {
  services: Services;
  app: FastifyInstance;
  cookie: string;
  project: Project;
  /** signs up another user; returns their id and an `api` acting as them */
  signup: () => Promise<{ userId: string; api: Harness['api']; project: Project }>;
  api: (method: InjectOptions['method'], url: string, payload?: unknown) => Promise<Response>;
  ingest: (
    key: string,
    batch: unknown,
    opts?: { ip?: string; origin?: string },
  ) => Promise<Response>;
  close: () => Promise<void>;
}

async function harness(options: AppOptions = {}): Promise<Harness> {
  const services = createServices(config);
  await runMigrations(services.pg, services.ch);
  const app = await buildApp(config, services, options);
  const signup = async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      headers: { 'content-type': 'application/json', origin: config.webOrigin },
      payload: {
        name: 'Int Test',
        email: `int-${randomUUID()}@example.com`,
        password: 'integration-pass',
      },
    });
    expect(res.statusCode).toBe(201);
    const me = res.json<MeResponse>();
    expect(me.workspaces).toHaveLength(1);
    const cookie = String(res.headers['set-cookie']).split(';')[0]!;
    const api: Harness['api'] = (method, url, payload) =>
      app.inject({
        method,
        url,
        headers: {
          cookie,
          ...(payload !== undefined && {
            'content-type': 'application/json',
            origin: config.webOrigin,
          }),
        },
        ...(payload !== undefined && { payload: payload as Record<string, unknown> }),
      });
    const projects = (await api('GET', '/api/projects')).json<ProjectsResponse>().projects;
    return { userId: me.user.id, cookie, api, project: projects[0]! };
  };
  const first = await signup();
  return {
    services,
    app,
    cookie: first.cookie,
    project: first.project,
    signup,
    api: first.api,
    ingest: (key, batch, opts = {}) =>
      app.inject({
        method: 'POST',
        url: `/v1/b?k=${key}`,
        remoteAddress: opts.ip ?? '127.0.0.1',
        headers: {
          'content-type': 'text/plain;charset=UTF-8',
          origin: opts.origin ?? 'http://localhost:7003',
        },
        payload: JSON.stringify(batch),
      }),
    close: async () => {
      await app.close();
      await closeServices(services);
    },
  };
}

function makeBatch(events: WireEvent[], extra: Partial<Batch> = {}): Batch {
  return {
    v: 1,
    sdk: 'web/test',
    at: Date.now(),
    a: randomUUID(),
    s: randomUUID(),
    e: events,
    ...extra,
  };
}

describe.skipIf(!reachable)('app (integration)', () => {
  let h: Harness;
  const sessionId = randomUUID();

  beforeAll(async () => {
    h = await harness();
    expect(h.project.key).toMatch(/^cl_/);
  });
  afterAll(async () => h?.close());

  it('serialises concurrent migration runs (advisory lock)', async () => {
    const runs = await Promise.all([
      runMigrations(h.services.pg, h.services.ch),
      runMigrations(h.services.pg, h.services.ch),
    ]);
    expect(runs).toEqual([[], []]);
  });

  it('rejects unauthenticated and cross-tenant access', async () => {
    const anonymous = await h.app.inject({
      method: 'GET',
      url: `/api/projects/${h.project.id}/overview`,
    });
    expect(anonymous.statusCode).toBe(401);
    expect((await h.api('GET', '/api/projects/2147483000/overview')).statusCode).toBe(404);
  });

  it('rejects cross-site mutations', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/projects',
      headers: {
        cookie: h.cookie,
        'content-type': 'application/json',
        origin: 'https://evil.example',
      },
      payload: { name: 'x' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('applies the CSRF guard to percent-encoded API paths', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: `/%61pi/projects/${h.project.id}/rotate-key`,
      headers: { cookie: h.cookie, 'content-type': 'text/plain', origin: 'https://evil.example' },
      payload: 'x',
    });
    expect(res.statusCode).toBe(415);
    const after = (await h.api('GET', `/api/projects/${h.project.id}`)).json<Project>();
    expect(after.key).toBe(h.project.key);
  });

  it('ingests a text/plain beacon batch and serves it back through the API', async () => {
    const now = Date.now();
    const batch = makeBatch(
      [
        { t: 'ss', ts: now, p: '/', sw: 1280, sh: 800 },
        { t: 'pv', ts: now, p: '/settings', pa: '/settings', ti: 'Settings' },
        { t: 'im', ts: now + 10, p: '/settings', els: ['save1', 'unused1'] },
        { t: 'ck', ts: now + 20, p: '/settings', el: 'save1' },
        { t: 'ck', ts: now + 30, p: '/settings', el: 'save1' },
        { t: 'rc', ts: now + 40, p: '/settings', el: 'save1', n: 4 },
        { t: 'pl', ts: now + 5000, p: '/settings', d: 5000, sd: 70 },
      ],
      {
        s: sessionId,
        u: 'int-user',
        ut: { plan: 'pro' },
        el: [
          { id: 'save1', k: 'button', tag: 'button', l: 'Save', c: 'Form', s: 'src/Form.tsx:9' },
          {
            id: 'unused1',
            k: 'button',
            tag: 'button',
            l: 'Never clicked',
            c: 'Form',
            s: 'src/Form.tsx:20',
          },
        ],
      },
    );
    const res = await h.ingest(h.project.key, batch);
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:7003');
    await h.services.writer.flush(); // element definitions are written in the background

    const body = (
      await h.api('GET', `/api/projects/${h.project.id}/elements`)
    ).json<ElementsResponse>();
    const save = body.rows.find((r) => r.id === 'save1');
    expect(save).toMatchObject({
      label: 'Save',
      source: 'src/Form.tsx:9',
      clicks: 2,
      people: 1,
      viewers: 1,
    });
    expect(save?.friction.rage_click).toBe(1);

    const unused = await h.api('GET', `/api/projects/${h.project.id}/elements?filter=unused`);
    expect(unused.json<ElementsResponse>().rows.map((r) => r.id)).toEqual(['unused1']);

    const o = (await h.api('GET', `/api/projects/${h.project.id}/overview?range=7d`)).json<
      OverviewResponse & { windows: { lists: { from: string; to: string } } }
    >();
    expect(o.kpis.people.value).toBe(1);
    expect(o.kpis.clicks.value).toBe(2);
    expect(o.topFriction[0]).toMatchObject({ type: 'rage_click', people: 1 });
    expect(o.windows.lists).toEqual(o.range);

    const listed = (await h.api('GET', '/api/projects')).json<ProjectsResponse>().projects;
    expect(listed.find((p) => p.id === h.project.id)?.eventsLast24h).toBeGreaterThanOrEqual(7);

    const person = await h.api('GET', `/api/projects/${h.project.id}/people/int-user`);
    expect(person.json<{ sessions: Array<{ id: string }> }>().sessions.map((x) => x.id)).toContain(
      sessionId,
    );

    const trail = await h.api('GET', `/api/projects/${h.project.id}/sessions/${sessionId}`);
    const t = trail.json<SessionDetailResponse>();
    expect(t.session.userId).toBe('int-user');
    expect(t.events.map((e) => e.type)).toEqual([
      'session_start',
      'pageview',
      'click',
      'click',
      'rage_click',
      'page_leave',
    ]);
  });

  it('stores lone UTF-16 surrogates as U+FFFD instead of failing the insert', async () => {
    const marker = `lone-${randomUUID()}`;
    const res = await h.ingest(
      h.project.key,
      makeBatch([{ t: 'er', ts: Date.now(), p: '/', m: `${marker}\ud800!` }], {
        u: 'surrogate\udc00user',
      }),
    );
    expect(res.statusCode).toBe(204);
    const [row] = await select<{ message: string; user_id: string; ok: number }>(
      h.services.ch,
      `SELECT message, user_id, isValidUTF8(message) AND isValidUTF8(user_id) AS ok
       FROM events WHERE project_id = {p:UInt32} AND startsWith(message, {m:String})`,
      { p: h.project.id, m: marker },
    );
    expect(row).toEqual({ message: `${marker}�!`, user_id: 'surrogate�user', ok: 1 });
  });

  it('fails only the request whose rows ClickHouse rejects, not the whole flush', async () => {
    const marker = `isolation-${randomUUID()}`;
    const row = (message: string) =>
      ({
        project_id: h.project.id,
        ts: new Date().toISOString().replace('T', ' ').slice(0, 23),
        type: 'custom',
        session_id: randomUUID(),
        anon_id: randomUUID(),
        name: 'probe',
        message,
      }) as unknown as EventRow;
    const [good, bad, alsoGood] = await Promise.allSettled([
      h.services.writer.writeEvents([row(`${marker}-a`)]),
      h.services.writer.writeEvents([row(`${marker}-\ud800`)]), // bypasses the normaliser on purpose
      h.services.writer.writeEvents([row(`${marker}-b`)]),
    ]);
    expect(good.status).toBe('fulfilled');
    expect(alsoGood.status).toBe('fulfilled');
    expect((bad as PromiseRejectedResult).reason).toBeInstanceOf(InsertRejectedError);
    const stored = await select<{ message: string }>(
      h.services.ch,
      'SELECT message FROM events WHERE project_id = {p:UInt32} AND startsWith(message, {m:String}) ORDER BY message',
      { p: h.project.id, m: marker },
    );
    expect(stored.map((r) => r.message)).toEqual([`${marker}-a`, `${marker}-b`]);
  });

  it('searches the latest element descriptor only', async () => {
    const def = (label: string) => ({
      id: 'renamed1',
      k: 'button' as const,
      tag: 'button',
      l: label,
      s: 'src/R.tsx:1',
    });
    await h.ingest(
      h.project.key,
      makeBatch([{ t: 'ck', ts: Date.now(), p: '/', el: 'renamed1' }], { el: [def('Old name')] }),
    );
    await h.services.writer.flush();
    await h.ingest(
      h.project.key,
      makeBatch([{ t: 'ck', ts: Date.now(), p: '/', el: 'renamed1' }], { el: [def('New name')] }),
    );
    await h.services.writer.flush();
    const search = async (q: string) =>
      (await h.api('GET', `/api/projects/${h.project.id}/elements?q=${q}`))
        .json<ElementsResponse>()
        .rows.map((r) => r.id);
    expect(await search('New')).toEqual(['renamed1']);
    expect(await search('Old')).toEqual([]);
  });

  it('reports the real total for a page past the end', async () => {
    const all = (
      await h.api('GET', `/api/projects/${h.project.id}/elements`)
    ).json<ElementsResponse>();
    expect(all.total).toBeGreaterThan(0);
    const past = (
      await h.api('GET', `/api/projects/${h.project.id}/elements?offset=500`)
    ).json<ElementsResponse>();
    expect(past).toEqual({ rows: [], total: all.total });
  });

  it('computes KPI deltas over exact windows (24h is 24 hours)', async () => {
    const created = await h.api('POST', '/api/projects', { name: 'KPI windows' });
    expect(created.statusCode).toBe(201);
    const project = created.json<Project>();
    const now = Date.now();
    const service = new IngestService(h.services.writer);
    await service.ingest(
      makeBatch(
        [
          { t: 'ck', ts: now - 1 * 3_600_000, p: '/', el: 'kpi1' },
          { t: 'ck', ts: now - 30 * 3_600_000, p: '/', el: 'kpi1' },
          { t: 'ck', ts: now - 50 * 3_600_000, p: '/', el: 'kpi1' },
        ],
        { at: now },
      ),
      { projectId: project.id, browser: '', os: '', device: '', country: '', now, backfill: true },
    );
    const o = (
      await h.api('GET', `/api/projects/${project.id}/overview?range=24h`)
    ).json<OverviewResponse>();
    expect(o.kpis.clicks).toEqual({ value: 1, previous: 1 });
    expect(o.series).toHaveLength(2);
    const { windows } = o as OverviewResponse & {
      windows: { kpis: { previousStart: string; start: string; end: string } };
    };
    expect(Date.parse(windows.kpis.end) - Date.parse(windows.kpis.start)).toBe(24 * 3_600_000);
    expect(Date.parse(windows.kpis.start) - Date.parse(windows.kpis.previousStart)).toBe(
      24 * 3_600_000,
    );
  });

  it('merges hourly rollups and partial-hour raw events into distinct people', async () => {
    const project = (await h.api('POST', '/api/projects', { name: 'KPI edges' })).json<Project>();
    const now = Date.now();
    const day = 24 * 3_600_000;
    const service = new IngestService(h.services.writer);
    const clicks = async (anon: string, offsets: number[]) =>
      service.ingest(
        makeBatch(
          offsets.map((ago) => ({ t: 'ck' as const, ts: now - ago, p: '/', el: 'edge1' })),
          { a: anon, s: randomUUID(), at: now },
        ),
        {
          projectId: project.id,
          browser: '',
          os: '',
          device: '',
          country: '',
          now,
          backfill: true,
        },
      );
    const [a, b] = [randomUUID(), randomUUID()];
    // a: near `end` (a partial hour unless now is on the hour) and 5h ago (a whole hour)
    await clicks(a, [60_000, 5 * 3_600_000]);
    // b: just after `start` (current window) and just before it (previous window)
    await clicks(b, [day - 60_000, day + 60_000]);
    const o = (
      await h.api('GET', `/api/projects/${project.id}/overview?range=24h`)
    ).json<OverviewResponse>();
    expect(o.kpis.people).toEqual({ value: 2, previous: 1 });
    expect(o.kpis.sessions).toEqual({ value: 2, previous: 1 });
    expect(o.kpis.clicks).toEqual({ value: 3, previous: 1 });
  });

  it('stores a retried batch (same id) only once', async () => {
    const marker = `retry-${randomUUID()}`;
    const batch = makeBatch([{ t: 'cu', ts: Date.now(), p: '/', n: marker }], {
      i: randomUUID().replaceAll('-', '').slice(0, 20),
    });
    const [first, concurrent] = await Promise.all([
      h.ingest(h.project.key, batch),
      h.ingest(h.project.key, batch),
    ]);
    const again = await h.ingest(h.project.key, batch);
    expect([first.statusCode, concurrent.statusCode, again.statusCode]).toEqual([204, 204, 204]);
    const [row] = await select<{ n: number }>(
      h.services.ch,
      'SELECT count() AS n FROM events WHERE project_id = {p:UInt32} AND name = {m:String}',
      { p: h.project.id, m: marker },
    );
    expect(row?.n).toBe(1);
    const bad = await h.ingest(h.project.key, { ...batch, i: 'Not An Id!' });
    expect(bad.statusCode).toBe(400);
  });

  it('treats an empty PATCH as a no-op', async () => {
    const res = await h.api('PATCH', `/api/projects/${h.project.id}`, {});
    expect(res.statusCode).toBe(200);
    expect(res.json<Project>().name).toBe(h.project.name);
  });

  it('answers 400 for absurd date ranges', async () => {
    const res = await h.api(
      'GET',
      `/api/projects/${h.project.id}/overview?from=0000-01-01&to=0000-01-02`,
    );
    expect(res.statusCode).toBe(400);
  });

  it('returns 409 to the loser of a concurrent signup race', async () => {
    const email = `race-${randomUUID()}@example.com`;
    const signup = () =>
      h.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        headers: { 'content-type': 'application/json', origin: config.webOrigin },
        payload: { name: 'Racer', email, password: 'integration-pass' },
      });
    const codes = (await Promise.all([signup(), signup(), signup()]))
      .map((r) => r.statusCode)
      .sort();
    expect(codes).toEqual([201, 409, 409]);
  });

  it('enforces the origin allowlist after it is configured', async () => {
    const patch = await h.api('PATCH', `/api/projects/${h.project.id}`, {
      allowedOrigins: ['https://app.example.com'],
    });
    expect(patch.statusCode).toBe(200);
    const res = await h.ingest(h.project.key, makeBatch([]), { origin: 'https://evil.example' });
    expect(res.statusCode).toBe(403);
  });
});

describe.skipIf(!reachable)('tenant isolation (integration)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await harness();
  });
  afterAll(async () => h?.close());

  it("hides another tenant's real project from reads and writes", async () => {
    const other = await h.signup();
    const id = other.project.id;
    for (const path of [
      '',
      '/overview',
      '/elements',
      '/friction',
      '/pages',
      '/people',
      '/live/presence',
      '/ai/status',
      '/inputs',
      '/assistant/threads',
    ]) {
      const res = await h.api('GET', `/api/projects/${id}${path}`);
      expect([path, res.statusCode]).toEqual([path, 404]);
    }
    const writes: Array<[InjectOptions['method'], string]> = [
      ['PATCH', ''],
      ['POST', '/rotate-key'],
      ['POST', '/assistant/ask'],
      ['DELETE', `/assistant/threads/${randomUUID()}`],
    ];
    for (const [method, path] of writes) {
      const res = await h.api(method, `/api/projects/${id}${path}`, { name: 'x', message: 'x' });
      expect([method, path, res.statusCode]).toEqual([method, path, 404]);
    }
    const after = (await other.api('GET', `/api/projects/${id}`)).json<Project>();
    expect(after).toMatchObject({ name: other.project.name, key: other.project.key });
  });

  it('keeps admin-only routes from members', async () => {
    const member = await h.signup();
    await h.services.pg.db
      .insert(memberships)
      .values({ workspaceId: h.project.workspaceId, userId: member.userId, role: 'member' });
    const url = `/api/projects/${h.project.id}`;
    expect((await member.api('GET', url)).statusCode).toBe(200);
    expect((await member.api('GET', `${url}/overview`)).statusCode).toBe(200);
    const patch = await member.api('PATCH', url, { name: 'Taken over' });
    expect(patch.statusCode).toBe(403);
    expect((await member.api('POST', `${url}/rotate-key`, {})).statusCode).toBe(403);
    const after = (await h.api('GET', url)).json<Project>();
    expect(after).toMatchObject({ name: h.project.name, key: h.project.key });
  });
});

describe.skipIf(!reachable)('ingest limits (integration)', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await harness({
      ingestLimiters: {
        projectEvents: new TokenBuckets(10, 0.001),
        ipRequests: new TokenBuckets(5, 0.001),
        ipInvalidKeys: new TokenBuckets(3, 0.001),
      },
    });
  });
  afterAll(async () => h?.close());

  it('limits unknown-key lookups per IP without blocking cached valid keys', async () => {
    const guesser = '203.0.113.7';
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) {
      codes.push(
        (await h.ingest(`cl_guess_${randomUUID().slice(0, 8)}`, makeBatch([]), { ip: guesser }))
          .statusCode,
      );
    }
    expect(codes).toEqual([401, 401, 401, 429]);
    // a key that is already cached still works from that IP
    expect((await h.ingest(h.project.key, makeBatch([]), { ip: '203.0.113.8' })).statusCode).toBe(
      204,
    );
    expect((await h.ingest(h.project.key, makeBatch([]), { ip: guesser })).statusCode).toBe(204);
  });

  it('charges the project budget by event count', async () => {
    const clicks = (n: number) =>
      makeBatch(
        Array.from({ length: n }, () => ({ t: 'ck' as const, ts: Date.now(), p: '/', el: 'x1' })),
      );
    // budget 10 minus 2 empty batches already sent above (1 each)
    expect((await h.ingest(h.project.key, clicks(9), { ip: '198.51.100.1' })).statusCode).toBe(429);
    expect((await h.ingest(h.project.key, clicks(3), { ip: '198.51.100.1' })).statusCode).toBe(204);
  });

  it('charges element definitions too', async () => {
    // 4 tokens left; one event plus 5 definitions costs 7
    const defs = Array.from({ length: 5 }, (_, n) => ({
      id: `def${n}`,
      k: 'button' as const,
      tag: 'button',
    }));
    const batch = makeBatch([{ t: 'im', ts: Date.now(), p: '/', els: defs.map((d) => d.id) }], {
      el: defs,
    });
    expect((await h.ingest(h.project.key, batch, { ip: '198.51.100.2' })).statusCode).toBe(429);
  });

  it('limits requests per client IP', async () => {
    const ip = '198.51.100.99';
    const codes: number[] = [];
    for (let i = 0; i < 6; i++)
      codes.push((await h.ingest('cl_malformed!', makeBatch([]), { ip })).statusCode);
    expect(codes.slice(-1)).toEqual([429]);
    expect(codes.filter((c) => c === 429)).toHaveLength(1);
  });
});
