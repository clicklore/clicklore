import { randomUUID } from 'node:crypto';
import { type Batch, LIMITS, type WireEvent } from '@clicklore/protocol';
import type {
  ElementDetailResponse,
  FrictionResponse,
  MeResponse,
  OverviewResponse,
  PagesResponse,
  PeopleResponse,
  Project,
  ProjectsResponse,
  RangedElementsResponse,
  SessionDetailResponse,
} from '@clicklore/protocol/api';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { InsightStore } from './ai/insights';
import { comparePeriods } from './ai/tools/compare';
import { type AppOptions, buildApp, closeServices, createServices, type Services } from './app';
import { select } from './clickhouse/client';
import type { EventRow } from './clickhouse/rows';
import { InsertRejectedError } from './clickhouse/writer';
import { loadConfig } from './config';
import { memberships } from './db/schema';
import { IngestService } from './ingest/service';
import { TokenBuckets } from './lib/token-bucket';
import { runMigrations } from './migrations';
import { DAY_MS, floorBucket, HOUR_MS } from './queries/range';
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

/** Store timestamped fixtures via the normaliser and the production rollup writer. */
async function backfill(
  h: Harness,
  projectId: number,
  events: WireEvent[],
  extra: Partial<Batch> = {},
): Promise<void> {
  const now = Date.now();
  const service = new IngestService(h.services.writer);
  const batches = [];
  for (let i = 0; i < events.length; i += LIMITS.maxEventsPerBatch) {
    const slice = events.slice(i, i + LIMITS.maxEventsPerBatch);
    batches.push(
      service.ingest(makeBatch(slice, { at: now, ...extra }), {
        projectId,
        browser: '',
        os: '',
        device: '',
        country: '',
        now,
        backfill: true,
      }),
    );
  }
  const results = await Promise.all(batches);
  expect(results.reduce((sum, r) => sum + r.accepted, 0)).toBe(events.length);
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
        { t: 'ss', ts: now - 5000, p: '/', sw: 1280, sh: 800 },
        { t: 'pv', ts: now - 5000, p: '/settings', pa: '/settings', ti: 'Settings' },
        { t: 'im', ts: now - 4990, p: '/settings', els: ['save1', 'unused1'] },
        { t: 'ck', ts: now - 4980, p: '/settings', el: 'save1' },
        { t: 'ck', ts: now - 4970, p: '/settings', el: 'save1' },
        { t: 'rc', ts: now - 4960, p: '/settings', el: 'save1', n: 4 },
        { t: 'pl', ts: now - 1, p: '/settings', d: 5000, sd: 70 },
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
    ).json<RangedElementsResponse>();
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
    expect(unused.json<RangedElementsResponse>().rows.map((r) => r.id)).toEqual(['unused1']);

    const o = (
      await h.api('GET', `/api/projects/${h.project.id}/overview?range=7d`)
    ).json<OverviewResponse>();
    expect(o.kpis.people.value).toBe(1);
    expect(o.kpis.clicks.value).toBe(2);
    expect(o.topFriction[0]).toMatchObject({ type: 'rage_click', people: 1 });
    expect(o.topElements[0]?.clicks).toBe(o.kpis.clicks.value);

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
        .json<RangedElementsResponse>()
        .rows.map((r) => r.id);
    expect(await search('New')).toEqual(['renamed1']);
    expect(await search('Old')).toEqual([]);
  });

  it('reports the real total for a page past the end', async () => {
    const all = (
      await h.api('GET', `/api/projects/${h.project.id}/elements`)
    ).json<RangedElementsResponse>();
    expect(all.total).toBeGreaterThan(0);
    const past = (
      await h.api('GET', `/api/projects/${h.project.id}/elements?offset=500`)
    ).json<RangedElementsResponse>();
    expect(past).toMatchObject({ rows: [], total: all.total });
  });

  it('uses one exact rolling window for KPIs, charts, feature totals, pages and people', async () => {
    const project = (
      await h.api('POST', '/api/projects', { name: 'Rolling windows' })
    ).json<Project>();
    const now = floorBucket(Date.now(), DAY_MS) + 18.5 * HOUR_MS;
    const clickAndPage = (ts: number): WireEvent[] => [
      { t: 'ck', ts, p: '/range', el: 'kpi1' },
      { t: 'pv', ts, p: '/range', pa: '/range' },
      { t: 'rc', ts, p: '/range', el: 'kpi1', n: 3 },
    ];
    await backfill(h, project.id, [
      ...clickAndPage(now - HOUR_MS),
      ...clickAndPage(now - DAY_MS), // inclusive start of the 24h range
      ...clickAndPage(now - 30 * HOUR_MS),
      ...clickAndPage(now - 7 * DAY_MS + 1),
      ...clickAndPage(now - 7 * DAY_MS - 1),
      ...clickAndPage(now), // exclusive end
    ]);
    const base = `/api/projects/${project.id}`;
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(now);
      for (const [preset, length, clicks, previous] of [
        ['24h', DAY_MS, 2, 1],
        ['7d', 7 * DAY_MS, 4, 1],
      ] as const) {
        const get = (path: string) => h.api('GET', `${base}/${path}?range=${preset}`);
        const [o, features, pages, people, friction, detail] = await Promise.all([
          get('overview').then((r) => r.json<OverviewResponse>()),
          get('elements').then((r) => r.json<RangedElementsResponse>()),
          get('pages').then((r) => r.json<PagesResponse>()),
          get('people').then((r) => r.json<PeopleResponse>()),
          get('friction').then((r) => r.json<FrictionResponse>()),
          get('elements/kpi1').then((r) => r.json<ElementDetailResponse>()),
        ]);
        const bounds = {
          from: new Date(now - length).toISOString(),
          to: new Date(now).toISOString(),
        };
        for (const result of [o, features, pages, people, friction, detail]) {
          expect(result.range).toEqual(bounds);
        }
        expect(o.previousFrom).toBe(new Date(now - 2 * length).toISOString());
        expect(o.kpis.clicks).toEqual({ value: clicks, previous });
        expect(o.bucket).toBe(preset === '24h' ? 'hour' : 'day');
        expect(o.series).toHaveLength(preset === '24h' ? 25 : 8);
        expect(o.series[0]?.partial).toBe(true);
        expect(o.series.at(-1)?.partial).toBe(true);
        expect(o.series.reduce((sum, point) => sum + point.clicks, 0)).toBe(clicks);
        expect(o.topElements[0]?.clicks).toBe(clicks);
        expect(features.rows[0]?.spark.reduce((sum, n) => sum + n, 0)).toBe(clicks);
        expect(pages.rows[0]?.views).toBe(clicks);
        expect(people.rows[0]?.clicks).toBe(clicks);
        expect(friction.totals.rage_click).toBe(clicks);
        expect(detail.byRoute[0]?.clicks).toBe(clicks);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('merges disjoint and overlapping audiences across UTC days', async () => {
    const project = (
      await h.api('POST', '/api/projects', { name: 'Feature audience' })
    ).json<Project>();
    const midnight = Date.UTC(2026, 0, 2);
    const route = '/audience';
    await backfill(
      h,
      project.id,
      [
        { t: 'ck', ts: midnight - 1, p: route, el: 'shared' },
        { t: 'ck', ts: midnight - 1, p: route, el: 'disjoint' },
        { t: 'im', ts: midnight + 1, p: route, els: ['shared'] },
      ],
      { u: 'clicker' },
    );
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        backfill(h, project.id, [{ t: 'im', ts: midnight + 1, p: route, els: ['disjoint'] }], {
          u: `viewer-${i}`,
        }),
      ),
    );
    const base = `/api/projects/${project.id}/elements`;
    const dates = 'from=2026-01-01&to=2026-01-02';
    const { rows } = (await h.api('GET', `${base}?${dates}`)).json<RangedElementsResponse>();
    expect(rows.find((row) => row.id === 'shared')).toMatchObject({
      people: 1,
      viewers: 1,
      audience: 1,
      usageRate: 1,
    });
    expect(rows.find((row) => row.id === 'disjoint')).toMatchObject({
      people: 1,
      viewers: 20,
      audience: 21,
      usageRate: 1 / 21,
    });
    const unused = (
      await h.api('GET', `${base}?${dates}&filter=unused`)
    ).json<RangedElementsResponse>();
    expect(unused.rows.map((row) => row.id)).toEqual(['disjoint']);
    const detail = (
      await h.api('GET', `${base}/shared?from=2026-01-01&to=2026-01-01`)
    ).json<ElementDetailResponse>();
    expect(detail.element).toMatchObject({ people: 1, viewers: 0, audience: 1, usageRate: 1 });
  });

  it('filters sparks by route and finds classified elements before ranking and pagination', async () => {
    const project = (
      await h.api('POST', '/api/projects', { name: 'Feature filters' })
    ).json<Project>();
    const ts = Date.UTC(2026, 0, 2, 12);
    const ranked = Array.from({ length: 201 }, (_, i): WireEvent[] => [
      { t: 'ck', ts, p: '/here', el: (1000 + i).toString(36) },
      { t: 'ck', ts, p: '/elsewhere', el: (1000 + i).toString(36) },
    ]).flat();
    await backfill(h, project.id, [...ranked, { t: 'ck', ts, p: '/here', el: 'rare' }]);
    const area = "Admin's reports";
    await new InsightStore(h.services.pg.db).upsert(project.id, 'fixture', [
      {
        elementId: Number.parseInt('rare', 36),
        area,
        name: 'Rare',
        intent: 'navigate',
        described: 'fixture',
      },
    ]);

    const base = `/api/projects/${project.id}`;
    const dates = 'from=2026-01-02&to=2026-01-02';
    const get = async (filters: string) => {
      const response = await h.api('GET', `${base}/elements?${dates}&${filters}`);
      expect(response.statusCode, response.body).toBe(200);
      return response.json<RangedElementsResponse>();
    };
    const top = await get('limit=200');
    expect(top.rows.some((row) => row.id === 'rare')).toBe(false);
    expect(top.total).toBe(202);
    const routeOnly = await get('route=%2Fhere&limit=1');
    expect(routeOnly.rows[0]).toMatchObject({ clicks: 1, spark: [1], routes: ['/here'] });
    const areaFilter = `area=${encodeURIComponent(area)}`;
    const filtered = await get(`${areaFilter}&route=%2Fhere&limit=1`);
    expect(filtered).toMatchObject({ rows: [{ id: 'rare', clicks: 1, spark: [1] }], total: 1 });
    expect(await get(`${areaFilter}&offset=1`)).toMatchObject({ rows: [], total: 1 });
    expect(await get(`${areaFilter}&route=%2Felsewhere`)).toMatchObject({ rows: [], total: 0 });
    const overview = (await h.api('GET', `${base}/overview?${dates}`)).json<OverviewResponse>();
    expect(overview.featureAreas).toEqual([{ area, clicks: 1, elements: 1, unused: 0 }]);
  });

  it('ranks assistant movers after measuring each group in both periods', async () => {
    const project = (
      await h.api('POST', '/api/projects', { name: 'Compare periods' })
    ).json<Project>();
    const now = Date.now();
    const previous = now - 1.5 * HOUR_MS;
    const current = now - 0.5 * HOUR_MS;
    const competitors = Array.from({ length: 500 }, (_, i): WireEvent[] => [
      { t: 'ck', ts: previous, p: `/other-${i}`, el: 'cmp1' },
      { t: 'ck', ts: previous, p: `/other-${i}`, el: 'cmp1' },
      { t: 'ck', ts: current, p: `/other-${i}`, el: 'cmp1' },
    ]).flat();
    await backfill(h, project.id, [
      ...competitors,
      { t: 'ck', ts: previous, p: '/mover', el: 'cmp1' },
      ...Array.from(
        { length: 3 },
        (): WireEvent => ({ t: 'ck', ts: current, p: '/mover', el: 'cmp1' }),
      ),
    ]);
    const result = await comparePeriods.execute(
      {
        ch: h.services.ch,
        log: h.app.log,
        query: {},
        projectId: project.id,
        now,
        areas: async () => new Map(),
      },
      { metric: 'clicks', hours: 1, groupBy: 'route', limit: 1 },
    );
    expect(result.data).toMatchObject({
      current: 503,
      previous: 1001,
      movers: [{ route: '/mover', current: 3, previous: 1, change: '+200%' }],
    });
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
