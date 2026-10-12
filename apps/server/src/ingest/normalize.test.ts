import { type Batch, LIMITS } from '@clicklore/protocol';
import { describe, expect, it } from 'vitest';
import { BatchError, batchCost, type IngestContext, normalizeBatch } from './normalize';

const NOW = Date.UTC(2026, 9, 10, 12, 0, 0);
const ctx: IngestContext = {
  projectId: 7,
  browser: 'Chrome',
  os: 'macOS',
  device: 'desktop',
  country: 'PL',
  now: NOW,
};

function batch(overrides: Partial<Batch> = {}): Batch {
  return {
    v: 1,
    sdk: 'web/0.1.0',
    at: NOW,
    a: '5B1C3F2E-8F6A-4C1D-9E2B-1A2B3C4D5E6F',
    s: '01a12400-0000-7000-8000-00000000abcd',
    e: [],
    ...overrides,
  };
}

describe('normalizeBatch', () => {
  it('maps a valid batch into rows', () => {
    const out = normalizeBatch(
      batch({
        u: 'user_1',
        ut: { email: 'a@b.co', plan: 'pro', nested: { no: true } as never },
        g: { org: 'acme' },
        el: [{ id: 'abc', k: 'button', tag: 'BUTTON', l: 'Save', c: 'Form', s: 'src/Form.tsx:3' }],
        e: [
          {
            t: 'ss',
            ts: NOW,
            p: '/',
            sw: 1440,
            sh: 900,
            lang: 'en',
            tz: 'UTC',
            r: 'https://g.co/',
            utm: { source: 'x', 'bad key': 'y' },
          },
          { t: 'pv', ts: NOW, p: '/projects/:id', pa: '/projects/12', ti: 'Project' },
          { t: 'ck', ts: NOW, p: '/projects/:id', el: 'abc', lb: 'Save now' },
          { t: 'rc', ts: NOW, p: '/', el: 'abc', n: 5 },
          { t: 'fa', ts: NOW, p: '/', el: 'abc', st: 500, m: 'POST /api/x' },
          { t: 'im', ts: NOW, p: '/', els: ['abc', 'abc', 'zz', 'BAD'] },
          { t: 'pl', ts: NOW, p: '/', d: 1234.6, sd: 140 },
          {
            t: 'cu',
            ts: NOW,
            p: '/',
            n: ' signup ',
            pr: { plan: 'pro', seats: 3, ok: true, x: null },
          },
        ],
      }),
      ctx,
    );

    expect(out.dropped).toBe(0);
    expect(out.events).toHaveLength(8);
    const [ss, pv, ck, rc, fa, im, pl, cu] = out.events;
    expect(ss).toMatchObject({
      project_id: 7,
      type: 'session_start',
      ts: '2026-10-10 12:00:00.000',
      anon_id: '5b1c3f2e-8f6a-4c1d-9e2b-1a2b3c4d5e6f',
      user_id: 'user_1',
      groups: { org: 'acme' },
      props: {
        referrer: 'https://g.co/',
        utm_source: 'x',
        screen: '1440x900',
        lang: 'en',
        tz: 'UTC',
      },
      browser: 'Chrome',
      country: 'PL',
      sdk: 'web/0.1.0',
    });
    expect(pv).toMatchObject({
      type: 'pageview',
      route: '/projects/:id',
      path: '/projects/12',
      props: { title: 'Project' },
    });
    expect(ck).toMatchObject({
      type: 'click',
      element_id: Number.parseInt('abc', 36),
      label: 'Save now',
    });
    expect(rc).toMatchObject({ type: 'rage_click', count: 5 });
    expect(fa).toMatchObject({ type: 'failed_action', status: 500, message: 'POST /api/x' });
    expect(im?.elements).toEqual([Number.parseInt('abc', 36), Number.parseInt('zz', 36)]);
    expect(pl).toMatchObject({ type: 'page_leave', duration_ms: 1235, scroll_depth: 100 });
    expect(cu).toMatchObject({
      type: 'custom',
      name: 'signup',
      props: { plan: 'pro', seats: '3', ok: 'true', x: 'null' },
    });

    expect(out.elements).toEqual([
      expect.objectContaining({
        element_id: Number.parseInt('abc', 36),
        kind: 'button',
        tag: 'button',
        label: 'Save',
      }),
    ]);
    expect(out.persons).toEqual([
      expect.objectContaining({
        user_id: 'user_1',
        traits: JSON.stringify({ email: 'a@b.co', plan: 'pro' }),
      }),
    ]);
  });

  it('maps captured field values and drops empty ones', () => {
    const long = 'x'.repeat(LIMITS.maxValueLength + 50);
    const out = normalizeBatch(
      batch({
        e: [
          { t: 'fv', ts: NOW, p: '/projects', el: 'abc', v: 'relaunch' },
          { t: 'fv', ts: NOW, p: '/projects', el: 'abc', v: long },
          { t: 'fv', ts: NOW, p: '/projects', el: 'abc', v: '' },
          { t: 'fv', ts: NOW, p: '/projects', el: 'abc' } as never,
        ],
      }),
      ctx,
    );
    expect(out.events.map((e) => [e.type, e.value.length])).toEqual([
      ['field_value', 8],
      ['field_value', LIMITS.maxValueLength],
    ]);
    expect(out.events[0]).toMatchObject({
      value: 'relaunch',
      element_id: Number.parseInt('abc', 36),
    });
    expect(out.dropped).toBe(2);
  });

  it('drops invalid events individually', () => {
    const out = normalizeBatch(
      batch({
        e: [
          { t: 'ck', ts: NOW, p: '/', el: 'abc' },
          { t: 'ck', ts: NOW, p: '/', el: 'NOT-AN-ID' },
          { t: 'zz', ts: NOW, p: '/' } as never,
          { t: 'toString', ts: NOW, p: '/' } as never,
          { t: 'pv', ts: NOW, p: '/' } as never,
          { t: 'cu', ts: NOW, p: '/', n: '   ' },
          { t: 'im', ts: NOW, p: '/', els: [] },
          { t: 'ck', ts: Number.NaN, p: '/', el: 'abc' },
          null as never,
        ],
      }),
      ctx,
    );
    expect(out.events).toHaveLength(1);
    expect(out.dropped).toBe(8);
  });

  it('corrects client clock skew and drops events beyond the allowed drift', () => {
    const clientClockAhead = 3_600_000;
    const out = normalizeBatch(
      batch({
        at: NOW + clientClockAhead,
        e: [
          { t: 'ck', ts: NOW + clientClockAhead - 1000, p: '/', el: 'a' },
          { t: 'ck', ts: NOW - 3 * LIMITS.maxClockDriftMs, p: '/', el: 'a' },
        ],
      }),
      ctx,
    );
    expect(out.events.map((e) => e.ts)).toEqual(['2026-10-10 11:59:59.000']);
    expect(out.dropped).toBe(1);
  });

  it('keeps historical events when backfilling', () => {
    const old = NOW - 20 * LIMITS.maxClockDriftMs;
    const out = normalizeBatch(batch({ e: [{ t: 'ck', ts: old, p: '/', el: 'a' }] }), {
      ...ctx,
      backfill: true,
    });
    expect(out.events).toHaveLength(1);
  });

  it('truncates long strings to protocol limits', () => {
    const long = 'x'.repeat(5000);
    const out = normalizeBatch(
      batch({
        e: [
          { t: 'er', ts: NOW, p: long, m: long },
          { t: 'ck', ts: NOW, p: '/', el: 'a', lb: long },
        ],
      }),
      ctx,
    );
    expect(out.events[0]?.route).toHaveLength(LIMITS.maxRouteLength);
    expect(out.events[0]?.message).toHaveLength(LIMITS.maxMessageLength);
    expect(out.events[1]?.label).toHaveLength(LIMITS.maxLabelLength);
  });

  it('makes every string well-formed UTF-16 (lone surrogates break ClickHouse inserts)', () => {
    const lone = 'a\ud800b';
    const out = normalizeBatch(
      batch({
        u: `user${lone}`,
        ut: { [`k${lone}`]: lone },
        g: { [`org${lone}`]: lone },
        el: [
          { id: 'abc', k: 'button', tag: 'button', l: lone, c: lone, s: lone, sel: lone, h: lone },
        ],
        e: [
          { t: 'pv', ts: NOW, p: `/x${lone}`, pa: lone, ti: lone },
          { t: 'ck', ts: NOW, p: '/', el: 'abc', lb: lone },
          { t: 'er', ts: NOW, p: '/', m: lone, src: lone },
          { t: 'cu', ts: NOW, p: '/', n: lone, pr: { [`p${lone}`]: lone } },
          {
            t: 'ss',
            ts: NOW,
            p: '/',
            sw: 1,
            sh: 1,
            r: lone,
            lang: lone,
            tz: lone,
            utm: { source: lone },
          },
        ],
      }),
      ctx,
    );
    const json = JSON.stringify(out);
    expect(json).not.toMatch(/\\ud[89a-f][0-9a-f]{2}/i);
    expect(out.events[0]?.route).toBe('/xa\ufffdb');
    expect(out.events[0]?.user_id).toBe('usera\ufffdb');
    expect(Object.keys(out.events[0]?.groups ?? {})).toEqual(['orga\ufffdb']);
    expect(out.persons[0]?.traits).toBe(JSON.stringify({ 'ka\ufffdb': 'a\ufffdb' }));
  });

  it('never cuts a surrogate pair when truncating', () => {
    const emoji = '\u{1F600}'; // two UTF-16 code units
    const label = `${'x'.repeat(LIMITS.maxLabelLength - 1)}${emoji}`;
    const out = normalizeBatch(
      batch({ e: [{ t: 'ck', ts: NOW, p: '/', el: 'a', lb: label }] }),
      ctx,
    );
    const kept = out.events[0]?.label ?? '';
    expect(kept).toBe('x'.repeat(LIMITS.maxLabelLength - 1));
    expect(kept.isWellFormed()).toBe(true);
  });

  it('keeps props, traits and groups within protocol limits', () => {
    const many = Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`k${i}`, 'v'.repeat(5000)]),
    );
    const utm = Object.fromEntries(
      Array.from({ length: 26 }, (_, i) => [
        String.fromCharCode(97 + i).repeat(3),
        'v'.repeat(5000),
      ]),
    );
    // JSON.parse creates an own `__proto__` key, exactly what an attacker's payload would contain
    const groups = JSON.parse(`{"__proto__":"x","${'x'.repeat(65)}":"long key","org":"acme"}`);
    const out = normalizeBatch(
      batch({
        u: 'u1',
        ut: many,
        g: groups,
        e: [
          { t: 'cu', ts: NOW, p: '/', n: 'big', pr: many },
          { t: 'ss', ts: NOW, p: '/', sw: 1, sh: 1, r: 'r'.repeat(5000), utm },
        ],
      }),
      ctx,
    );
    expect(out.events[0]!.groups).toEqual({ org: 'acme' });
    expect(Object.keys(out.events[1]!.props).filter((k) => k.startsWith('utm_'))).toHaveLength(10);
    const maps = [
      out.events[0]!.props,
      out.events[1]!.props,
      out.events[0]!.groups,
      JSON.parse(out.persons[0]!.traits) as Record<string, string>,
    ];
    for (const map of maps) {
      expect(Object.keys(map).length).toBeLessThanOrEqual(LIMITS.maxPropKeys);
      for (const [key, value] of Object.entries(map)) {
        expect(key.length).toBeLessThanOrEqual(64);
        expect(String(value).length).toBeLessThanOrEqual(LIMITS.maxPropValueLength);
      }
    }
  });

  it('rejects malformed batches', () => {
    expect(() => normalizeBatch(null, ctx)).toThrow(BatchError);
    expect(() => normalizeBatch([], ctx)).toThrow(BatchError);
    expect(() => normalizeBatch({ ...batch(), v: 2 }, ctx)).toThrow(/version/);
    expect(() => normalizeBatch({ ...batch(), at: 'now' }, ctx)).toThrow(/at/);
    expect(() => normalizeBatch({ ...batch(), a: 'not-a-uuid' }, ctx)).toThrow(/`a`/);
    expect(() => normalizeBatch({ ...batch(), s: '' }, ctx)).toThrow(/`s`/);
    expect(() => normalizeBatch({ ...batch(), u: '' }, ctx)).toThrow(/`u`/);
    expect(() => normalizeBatch({ ...batch(), e: 'x' }, ctx)).toThrow(/`e`/);
    const tooMany = Array.from({ length: LIMITS.maxEventsPerBatch + 1 }, () => ({
      t: 'id',
      ts: NOW,
      p: '/',
    }));
    expect(() => normalizeBatch({ ...batch(), e: tooMany }, ctx)).toThrow(/more than/);
  });

  it('ignores invalid element definitions and unknown kinds', () => {
    const out = normalizeBatch(
      batch({
        el: [
          { id: 'BAD', k: 'button', tag: 'b' },
          { id: 'ok', k: 'spaceship' as never, tag: 'div' },
        ],
      }),
      ctx,
    );
    expect(out.elements).toEqual([
      expect.objectContaining({ element_id: Number.parseInt('ok', 36), kind: 'other' }),
    ]);
  });

  it('rejects element id 0, which is the "no element" value', () => {
    const out = normalizeBatch(
      batch({
        el: [
          { id: '0', k: 'button', tag: 'button' },
          { id: 'abc', k: 'button', tag: 'button' },
        ],
        e: [
          { t: 'ck', ts: NOW, p: '/', el: '0' },
          { t: 'im', ts: NOW, p: '/', els: ['0', 'abc'] },
          { t: 'im', ts: NOW, p: '/', els: ['0'] },
          { t: 'fb', ts: NOW, p: '/', el: 'abc', n: 2, lf: '0' },
        ],
      }),
      ctx,
    );
    expect(out.events.map((e) => e.type)).toEqual(['impressions', 'form_abandon']);
    expect(out.events[0]?.elements).toEqual([Number.parseInt('abc', 36)]);
    expect(out.events[1]?.props).toEqual({});
    expect(out.elements.map((d) => d.element_id)).toEqual([Number.parseInt('abc', 36)]);
    expect(out.dropped).toBe(2);
  });

  it('passes a valid batch id through and rejects malformed ones', () => {
    expect(normalizeBatch(batch({ i: 'k3j9x0a1b2c3' }), ctx).batchId).toBe('k3j9x0a1b2c3');
    expect(normalizeBatch(batch(), ctx).batchId).toBeUndefined();
    expect(normalizeBatch({ ...batch(), i: null }, ctx).batchId).toBeUndefined();
    for (const bad of ['', 'short', 'UPPERCASE123', 'has space 123', 'x'.repeat(33), 42]) {
      expect(() => normalizeBatch({ ...batch(), i: bad }, ctx)).toThrow(/`i`/);
    }
  });

  it('charges events, element definitions and person traits against the project budget', () => {
    const defs = Array.from({ length: 20 }, (_, n) => ({
      id: (n + 1).toString(36),
      k: 'button' as const,
      tag: 'button',
    }));
    expect(batchCost(normalizeBatch(batch(), ctx))).toBe(1);
    expect(batchCost(normalizeBatch(batch({ el: defs }), ctx))).toBe(21);
    const identified = normalizeBatch(
      batch({ u: 'u1', ut: { plan: 'pro' }, e: [{ t: 'id', ts: NOW, p: '/' }] }),
      ctx,
    );
    expect(batchCost(identified)).toBe(3);
  });
});
