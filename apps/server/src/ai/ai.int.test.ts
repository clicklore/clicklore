import { randomUUID } from 'node:crypto';
import type { Batch, WireEvent } from '@clicklore/protocol';
import type {
  AssistantThreadsResponse,
  InputsResponse,
  InputThemesResponse,
  InputValuesResponse,
  Project,
  ProjectsResponse,
} from '@clicklore/protocol/api';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, closeServices, createServices, type Services } from '../app';
import { loadConfig } from '../config';
import { IngestService } from '../ingest/service';
import { Secret } from '../lib/secret';
import { runMigrations } from '../migrations';
import { integrationInfra } from '../testing/infra';
import { runTool, type ToolContext } from './tools';

/**
 * AI routes and tools against the local ClickHouse/Postgres, with the model API stubbed.
 * Skipped automatically when the infra is down.
 */

const base = { ...loadConfig(), logLevel: 'silent' as const };
const config = { ...base, ai: { ...base.ai, apiKey: new Secret('test-key') } };
const reachable = await integrationInfra(base);

const HOUR = 3_600_000;

/** Scripted model API: each call takes the next response off the queue. */
const modelResponses: Array<() => Response> = [];
const modelRequests: Array<Record<string, unknown>> = [];
const stubFetch: typeof fetch = async (_url, init) => {
  modelRequests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
  const next = modelResponses.shift();
  return next ? next() : new Response('{"error":"unscripted"}', { status: 500 });
};

function sseResponse(chunks: unknown[]): () => Response {
  return () =>
    new Response(
      `${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`,
      {
        headers: { 'content-type': 'text/event-stream' },
      },
    );
}

function jsonResponse(content: string): () => Response {
  return () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 50, completion_tokens: 20 },
      }),
    );
}

describe.skipIf(!reachable)('AI routes and tools (integration)', () => {
  let services: Services;
  let app: FastifyInstance;
  let cookie: string;
  let project: Project;
  let tools: ToolContext;
  const now = Date.now();
  const sessionA = randomUUID();
  const sessionB = randomUUID();

  const api = (method: InjectOptions['method'], url: string, payload?: unknown) =>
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

  beforeAll(async () => {
    services = createServices(config);
    await runMigrations(services.pg, services.ch);
    app = await buildApp(config, services, { aiFetch: stubFetch });
    const signup = await app.inject({
      method: 'POST',
      url: '/api/auth/signup',
      headers: { 'content-type': 'application/json', origin: config.webOrigin },
      payload: {
        name: 'AI Test',
        email: `ai-${randomUUID()}@example.com`,
        password: 'integration-pass',
      },
    });
    cookie = String(signup.headers['set-cookie']).split(';')[0]!;
    project = (await api('GET', '/api/projects')).json<ProjectsResponse>().projects[0]!;
    tools = {
      ch: services.ch,
      query: {},
      log: app.log,
      projectId: project.id,
      now,
      areas: async () => new Map(),
    };

    const ingest = new IngestService(services.writer);
    const ctx = {
      projectId: project.id,
      browser: 'Chrome',
      os: 'macOS',
      device: 'desktop',
      country: 'PL',
      now,
      backfill: true,
    };
    const batch = (
      s: string,
      u: string | undefined,
      events: WireEvent[],
      extra: Partial<Batch> = {},
    ): Batch => ({
      v: 1,
      sdk: 'web/test',
      at: now,
      a: randomUUID(),
      s,
      ...(u && { u }),
      e: events,
      ...extra,
    });
    const defs = [
      {
        id: 'save1',
        k: 'button' as const,
        tag: 'button',
        l: 'Save',
        c: 'Form',
        s: 'src/Form.tsx:9',
      },
      {
        id: 'search1',
        k: 'input' as const,
        tag: 'input',
        l: 'Search',
        c: 'SearchBar',
        s: 'src/Search.tsx:3',
      },
    ];
    await ingest.ingest(
      batch(
        sessionA,
        'ada',
        [
          { t: 'ck', ts: now - 0.5 * HOUR, p: '/settings', el: 'save1' },
          { t: 'ck', ts: now - 0.4 * HOUR, p: '/settings', el: 'save1' },
          { t: 'rc', ts: now - 0.3 * HOUR, p: '/settings', el: 'save1', n: 5 },
          { t: 'fv', ts: now - 0.3 * HOUR, p: '/search', el: 'search1', v: 'invoice' },
          { t: 'fv', ts: now - 0.2 * HOUR, p: '/search', el: 'search1', v: 'invoice' },
          { t: 'fv', ts: now - 0.1 * HOUR, p: '/search', el: 'search1', v: 'refund policy' },
        ],
        { ut: { name: 'Ada Lovelace', email: 'ada@example.com' }, el: defs },
      ),
      ctx,
    );
    await ingest.ingest(
      batch(
        sessionB,
        undefined,
        [
          { t: 'ck', ts: now - 2 * HOUR, p: '/settings', el: 'save1' },
          { t: 'ck', ts: now - 30 * HOUR, p: '/settings', el: 'save1' },
        ],
        { el: defs },
      ),
      ctx,
    );
    await services.writer.flush();
  });

  afterAll(async () => {
    await app?.close();
    if (services) await closeServices(services);
  });

  async function tool(name: string, args: unknown) {
    const run = await runTool(tools, name, JSON.stringify(args));
    expect(run.ok, run.content).toBe(true);
    return { run, data: JSON.parse(run.content) as Record<string, unknown> };
  }

  it('query_events uses exact windows', async () => {
    const lastHour = await tool('query_events', {
      metric: 'clicks',
      groupBy: 'none',
      sinceHours: 1,
    });
    const last3h = await tool('query_events', { metric: 'clicks', groupBy: 'none', sinceHours: 3 });
    const lastDays = await tool('query_events', {
      metric: 'clicks',
      groupBy: 'none',
      sinceHours: 48,
    });
    expect([lastHour.data.total, last3h.data.total, lastDays.data.total]).toEqual([2, 3, 4]);
  });

  it('query_events groups by person with names and filters by event type', async () => {
    const people = await tool('query_events', {
      metric: 'events',
      groupBy: 'person',
      sinceHours: 3,
    });
    expect(people.run.label).toBe('Most active people · last 3 hours');
    const rows = people.data.rows as Array<Record<string, unknown>>;
    expect(rows[0]).toMatchObject({
      personId: 'ada',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      value: 6,
    });
    expect(rows[1]).toMatchObject({ userId: null, value: 1 });

    const rage = await tool('query_events', {
      metric: 'events',
      groupBy: 'element',
      sinceHours: 24,
      eventTypes: ['rage_click'],
    });
    expect(rage.run.label).toBe('Rage clicks by element · last 24 hours');
    expect(rage.data.rows).toEqual([
      expect.objectContaining({
        element: expect.objectContaining({ label: 'Save', component: 'Form' }),
        value: 1,
      }),
    ]);
  });

  it('person filters and input values work', async () => {
    const ada = await tool('query_events', {
      metric: 'clicks',
      groupBy: 'none',
      sinceHours: 48,
      personId: 'ada',
    });
    expect(ada.data.total).toBe(2);
    const values = await tool('top_input_values', { sinceHours: 24 });
    expect(values.data).toEqual([
      expect.objectContaining({ field: 'Search', value: 'invoice', count: 2 }),
      expect.objectContaining({ field: 'Search', value: 'refund policy', count: 1 }),
    ]);
    const missing = await runTool(tools, 'get_person', JSON.stringify({ personId: 'nobody' }));
    expect(missing.ok).toBe(false);
    expect(missing.content).toContain('search_people');
  });

  it('serves captured inputs per field and per value', async () => {
    const inputs = (
      await api('GET', `/api/projects/${project.id}/inputs?range=7d`)
    ).json<InputsResponse>();
    expect(inputs.rows).toEqual([
      expect.objectContaining({
        element: expect.objectContaining({ id: 'search1', label: 'Search' }),
        values: 3,
        distinctValues: 2,
        people: 1,
        topValues: [
          { value: 'invoice', count: 2 },
          { value: 'refund policy', count: 1 },
        ],
      }),
    ]);
    const filtered = (
      await api('GET', `/api/projects/${project.id}/inputs/search1?range=7d&q=REFUND`)
    ).json<InputValuesResponse>();
    expect(filtered).toMatchObject({
      total: 1,
      values: [{ value: 'refund policy', count: 1, people: 1 }],
    });
    const pastEnd = (
      await api('GET', `/api/projects/${project.id}/inputs/search1?range=7d&offset=10`)
    ).json<InputValuesResponse>();
    expect(pastEnd).toMatchObject({ total: 2, values: [] });
  });

  it('clusters input values into cached AI themes', async () => {
    modelResponses.push(
      jsonResponse(
        JSON.stringify({
          themes: [{ name: 'Billing', description: 'Money questions', values: [0, 1] }],
        }),
      ),
    );
    const url = `/api/projects/${project.id}/inputs/search1/themes?range=7d`;
    const first = (await api('POST', url, {})).json<InputThemesResponse>();
    expect(first.themes).toEqual([
      {
        name: 'Billing',
        description: 'Money questions',
        count: 3,
        examples: ['invoice', 'refund policy'],
      },
    ]);
    const callsBefore = modelRequests.length;
    expect((await api('POST', url, {})).json<InputThemesResponse>()).toEqual(first);
    expect(modelRequests.length).toBe(callsBefore);
  });

  it('streams an assistant answer over SSE and stores the thread', async () => {
    modelResponses.push(
      sseResponse([
        { choices: [{ delta: { content: 'Let me check.' } }] },
        {
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_1',
                    function: {
                      name: 'query_events',
                      arguments: '{"metric":"events","groupBy":"person","sinceHours":3}',
                    },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
          usage: { prompt_tokens: 900, completion_tokens: 30 },
        },
      ]),
      sseResponse([
        { choices: [{ delta: { content: 'Ada Lovelace was the most active ' } }] },
        {
          choices: [{ delta: { content: 'person in the last 3 hours.' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 1200, completion_tokens: 15 },
        },
      ]),
    );
    const res = await api('POST', `/api/projects/${project.id}/assistant/ask`, {
      message: 'Who was most active in the last 3 hours?',
    });
    expect(res.headers['content-type']).toContain('text/event-stream');
    const events = res.body
      .split('\n\n')
      .map((block) => ({
        event: /^event: (\w+)/m.exec(block)?.[1],
        data: /^data: (.*)$/m.exec(block)?.[1],
      }))
      .filter((e) => e.event);
    expect(events.map((e) => e.event)).toEqual(
      expect.arrayContaining(['thread', 'step', 'delta', 'done']),
    );
    expect(events[0]?.event).toBe('thread');
    const text = events
      .filter((e) => e.event === 'delta')
      .map((e) => (JSON.parse(e.data!) as { text: string }).text)
      .join('');
    expect(text).toBe('Ada Lovelace was the most active person in the last 3 hours.');
    const done = JSON.parse(events.find((e) => e.event === 'done')!.data!) as {
      message: { content: string; steps: Array<{ label: string }>; usage: { inputTokens: number } };
    };
    expect(done.message.steps[0]?.label).toBe('Most active people · last 3 hours');
    expect(done.message.usage.inputTokens).toBe(2100);

    // the tool result went back to the model, scoped to this project
    const followUp = modelRequests.at(-1)!;
    const toolMessage = (followUp.messages as Array<{ role: string; content: string }>).find(
      (m) => m.role === 'tool',
    );
    expect(toolMessage?.content).toContain('Ada Lovelace');

    const threads = (
      await api('GET', `/api/projects/${project.id}/assistant/threads`)
    ).json<AssistantThreadsResponse>();
    expect(threads.threads[0]?.title).toBe('Who was most active in the last 3 hours?');
    const thread = await api(
      'GET',
      `/api/projects/${project.id}/assistant/threads/${threads.threads[0]!.id}`,
    );
    expect(
      thread.json<{ messages: Array<{ role: string }> }>().messages.map((m) => m.role),
    ).toEqual(['user', 'assistant']);
    expect(
      (
        await api(
          'DELETE',
          `/api/projects/${project.id}/assistant/threads/${threads.threads[0]!.id}`,
          {},
        )
      ).statusCode,
    ).toBe(204);
  });

  it('rejects unknown threads, bad input and reports status', async () => {
    const unknown = await api('POST', `/api/projects/${project.id}/assistant/ask`, {
      message: 'hi',
      threadId: randomUUID(),
    });
    expect(unknown.statusCode).toBe(404);
    expect(
      (await api('POST', `/api/projects/${project.id}/assistant/ask`, { message: '' })).statusCode,
    ).toBe(400);
    const status = (await api('GET', `/api/projects/${project.id}/ai/status`)).json();
    expect(status).toMatchObject({
      enabled: true,
      usageToday: { limitTokens: config.ai.dailyTokenLimit },
    });
    expect((await api('GET', `/api/projects/${project.id}/ai/elements`)).json()).toEqual({
      insights: [],
      areas: [],
    });
  });
});
