import type { EventType } from '@clicklore/protocol';
import type { LiveEvent, LivePresence } from '@clicklore/protocol/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { msToChTime } from '../clickhouse/client';
import type { EventRow, NormalizedBatch } from '../clickhouse/rows';
import { type LiveRow, toLiveEvent, toLiveRow } from './events';
import { LiveCapacityError, LiveHub, type LiveMessage } from './hub';
import type { LiveSource } from './source';

const PROJECT = 7;
let clock = Date.parse('2026-10-10T12:00:00Z');

function row(type: EventType, overrides: Partial<EventRow> = {}): EventRow {
  return {
    project_id: PROJECT,
    ts: msToChTime(clock),
    type,
    session_id: '0192e4c0-0000-7000-8000-000000000001',
    anon_id: '11111111-1111-4111-8111-111111111111',
    user_id: '',
    route: '/projects/:id',
    path: '/projects/1',
    element_id: 42,
    label: '',
    elements: [],
    name: '',
    message: '',
    value: '',
    duration_ms: 0,
    count: 0,
    status: 0,
    scroll_depth: 0,
    props: {},
    groups: {},
    browser: 'Chrome',
    os: 'Linux',
    device: 'desktop',
    country: '',
    sdk: 'web/test',
    ...overrides,
  };
}

function batch(...events: EventRow[]): NormalizedBatch {
  return { events, elements: [], persons: [], dropped: 0 };
}

function fakeSource(history: LiveEvent[] = [], presence: LivePresence[] = []) {
  const source = {
    recent: vi.fn(async () => history),
    presence: vi.fn(async () => ({ presence, total: presence.length })),
    toLiveEvents: vi.fn(async (_projectId: number, rows: LiveRow[]) =>
      rows.flatMap((r) => toLiveEvent(r, null, null) ?? []),
    ),
  } satisfies LiveSource;
  return source;
}

function collector() {
  const messages: LiveMessage[] = [];
  return {
    sink: (m: LiveMessage) => messages.push(m),
    messages,
    events: () => messages.flatMap((m) => (m.event === 'events' ? m.data.events : [])),
    presence: () => messages.filter((m) => m.event === 'presence').at(-1),
  };
}

/** Lets the async toLiveEvents promise settle, then runs one flush tick. */
async function tick(ms = 250) {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('LiveHub', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: clock });
  });
  afterEach(() => {
    vi.useRealTimers();
    clock = Date.parse('2026-10-10T12:00:00Z');
  });

  it('streams published events after start, coalesced and without impressions', async () => {
    const source = fakeSource();
    const hub = new LiveHub(source, null, { now: () => clock });
    const c = collector();
    const sub = await hub.subscribe(PROJECT, 'u1', c.sink);
    expect(sub.snapshot).toEqual({ events: [], presence: [], presenceTotal: 0 });
    sub.start();

    hub.publish(batch(row('pageview', { element_id: 0 }), row('impressions'), row('click')));
    hub.publish(batch(row('rage_click', { count: 4 })));
    await tick();

    const events = c.events();
    expect(events.map((e) => [e.type, e.category])).toEqual([
      ['pageview', 'navigation'],
      ['click', 'interaction'],
      ['rage_click', 'friction'],
    ]);
    expect(events[2]?.detail).toBe('4 rapid clicks');
    // One coalesced frame for both batches.
    expect(c.messages.filter((m) => m.event === 'events')).toHaveLength(1);
    hub.close();
  });

  it('holds events until start and drops ones already in the snapshot', async () => {
    const already = toLiveEvent(toLiveRow(row('click')), null, null) as LiveEvent;
    const source = fakeSource([already]);
    const hub = new LiveHub(source, null, { now: () => clock });
    const c = collector();
    const sub = await hub.subscribe(PROJECT, 'u1', c.sink);
    hub.publish(batch(row('click'), row('dead_click')));
    await tick();
    expect(c.events()).toEqual([]);
    sub.start();
    await tick();
    expect(c.events().map((e) => e.type)).toEqual(['dead_click']);
    hub.close();
  });

  it('bounds each subscriber queue by dropping the oldest events', async () => {
    const hub = new LiveHub(fakeSource(), null, { now: () => clock, maxQueue: 3 });
    const c = collector();
    const sub = await hub.subscribe(PROJECT, 'u1', c.sink);
    hub.publish(batch(...[1, 2, 3, 4, 5].map((n) => row('click', { element_id: n }))));
    await vi.advanceTimersByTimeAsync(0);
    sub.start();
    await tick();
    expect(c.events().map((e) => e.element)).toHaveLength(3);
    expect(c.events().map((e) => e.id)).toEqual(
      [3, 4, 5].map((n) => toLiveEvent(toLiveRow(row('click', { element_id: n })), null, null)?.id),
    );
    hub.close();
  });

  it('tracks presence per session and expires idle sessions', async () => {
    const seeded: LivePresence = {
      sessionId: 'old-session',
      personId: 'p0',
      userId: null,
      personName: null,
      route: '/',
      lastTs: new Date(clock - 60_000).toISOString(),
      lastAction: 'opened /',
      events: 3,
    };
    const hub = new LiveHub(fakeSource([], [seeded]), null, {
      now: () => clock,
      presenceWindowMs: 5 * 60_000,
    });
    const c = collector();
    const sub = await hub.subscribe(PROJECT, 'u1', c.sink);
    expect(sub.snapshot.presence.map((p) => p.sessionId)).toEqual(['old-session']);
    sub.start();

    hub.publish(batch(row('click', { user_id: 'jane', label: 'Export CSV' })));
    await tick();
    const live = c.presence();
    expect(live?.event === 'presence' && live.data.presence[0]).toMatchObject({
      personId: 'jane',
      route: '/projects/:id',
      lastAction: 'clicked Export CSV',
      events: 1,
    });

    clock += 4.5 * 60_000;
    await tick();
    const later = c.presence();
    expect(later?.event === 'presence' && later.data.presence.map((p) => p.sessionId)).toEqual([
      '0192e4c0-0000-7000-8000-000000000001',
    ]);
    expect(later?.event === 'presence' && later.data.total).toBe(1);
    hub.close();
  });

  it('caps tracked sessions, lists the most recent ones and reports the total', async () => {
    const hub = new LiveHub(fakeSource(), null, {
      now: () => clock,
      maxPresence: 5,
      presenceLimit: 3,
    });
    const c = collector();
    const sub = await hub.subscribe(PROJECT, 'u1', c.sink);
    sub.start();
    const session = (n: number) => `0192e4c0-0000-7000-8000-00000000000${n}`;
    for (let n = 1; n <= 7; n++) {
      hub.publish(batch(row('click', { session_id: session(n), ts: msToChTime(clock + n) })));
    }
    await tick();
    const last = c.presence();
    expect(last?.event === 'presence' && last.data.presence.map((p) => p.sessionId)).toEqual([
      session(7),
      session(6),
      session(5),
    ]);
    // sessions 1 and 2 were the least recently active beyond the cap of 5
    expect(last?.event === 'presence' && last.data.total).toBe(5);
    expect((await hub.presence(PROJECT)).total).toBe(5);
    hub.close();
  });

  it('sends presence at most once per interval', async () => {
    const hub = new LiveHub(fakeSource(), null, { now: () => Date.now() });
    const c = collector();
    const sub = await hub.subscribe(PROJECT, 'u1', c.sink);
    sub.start();
    for (let i = 0; i < 4; i++) {
      hub.publish(batch(row('click', { label: `click ${i}`, ts: msToChTime(Date.now()) })));
      await tick(250);
    }
    expect(c.messages.filter((m) => m.event === 'events')).toHaveLength(4);
    expect(c.messages.filter((m) => m.event === 'presence')).toHaveLength(1);
    await tick(1000);
    const presence = c.messages.filter((m) => m.event === 'presence');
    expect(presence).toHaveLength(2);
    expect(presence[1]?.event === 'presence' && presence[1].data.presence[0]?.lastAction).toBe(
      'clicked click 3',
    );
    hub.close();
  });

  it('does no work for projects nobody is watching', () => {
    const source = fakeSource();
    const hub = new LiveHub(source, null);
    hub.publish(batch(row('click')));
    expect(source.toLiveEvents).not.toHaveBeenCalled();
  });

  it('enforces per-project and per-user stream limits and frees slots on close', async () => {
    const hub = new LiveHub(fakeSource(), null, { maxPerProject: 2, maxPerUser: 1 });
    const a = await hub.subscribe(PROJECT, 'u1', () => undefined);
    await expect(hub.subscribe(PROJECT, 'u1', () => undefined)).rejects.toBeInstanceOf(
      LiveCapacityError,
    );
    const b = await hub.subscribe(PROJECT, 'u2', () => undefined);
    await expect(hub.subscribe(PROJECT, 'u3', () => undefined)).rejects.toBeInstanceOf(
      LiveCapacityError,
    );
    a.close();
    b.close();
    expect(hub.subscribers(PROJECT)).toBe(0);
    await expect(hub.subscribe(PROJECT, 'u1', () => undefined)).resolves.toBeDefined();
    hub.close();
  });

  it('releases the slot when loading the snapshot fails', async () => {
    const source = fakeSource();
    source.recent.mockRejectedValueOnce(new Error('clickhouse down'));
    const hub = new LiveHub(source, null, { maxPerUser: 1 });
    await expect(hub.subscribe(PROJECT, 'u1', () => undefined)).rejects.toThrow('clickhouse down');
    expect(hub.subscribers(PROJECT)).toBe(0);
    await expect(hub.subscribe(PROJECT, 'u1', () => undefined)).resolves.toBeDefined();
    hub.close();
  });
});
