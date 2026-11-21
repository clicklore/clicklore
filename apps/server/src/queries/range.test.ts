import { describe, expect, it } from 'vitest';
import { ToolInputError } from '../ai/tools/types';
import { resolveWindow } from '../ai/tools/window';
import { splitStatements } from '../clickhouse/migrate';
import { ConfigError, loadConfig } from '../config';
import { DAY_MS as DAY, fillBuckets, HOUR_MS as HOUR, parseRange, parseUtcDay } from './range';
import { personParams } from './sessions';

const NOW = new Date(Date.UTC(2026, 9, 10, 15, 30));

describe('parseRange', () => {
  it('defaults to a rolling 30 days and includes both partial edge days', () => {
    const r = parseRange({}, NOW);
    expect(r.bounds).toEqual({
      from: '2026-09-10T15:30:00.000Z',
      to: '2026-10-10T15:30:00.000Z',
    });
    expect(r.buckets).toHaveLength(31);
    expect(r.buckets[0]).toEqual({ start: '2026-09-10T00:00:00.000Z', partial: true });
    expect(r.buckets.filter((b) => b.partial)).toHaveLength(2);
    expect(r.window).toEqual({
      start: NOW.getTime() - 30 * DAY,
      end: NOW.getTime(),
      prevStart: NOW.getTime() - 60 * DAY,
    });
  });

  it.each([
    ['24h', DAY],
    ['7d', 7 * DAY],
    ['30d', 30 * DAY],
    ['90d', 90 * DAY],
  ])('uses equally long rolling periods for %s', (range, length) => {
    const { window } = parseRange({ range }, NOW);
    expect(window.end - window.start).toBe(length);
    expect(window.start - window.prevStart).toBe(length);
    expect(window.end).toBe(NOW.getTime());
  });

  it('uses hourly buckets for 24h and marks partial hours at both ends', () => {
    const r = parseRange({ range: '24h' }, NOW);
    expect(r.bucket).toBe('hour');
    expect(r.buckets).toHaveLength(25);
    expect(r.buckets.filter((b) => b.partial)).toEqual([
      { start: '2026-10-09T15:00:00.000Z', partial: true },
      { start: '2026-10-10T15:00:00.000Z', partial: true },
    ]);
    const aligned = parseRange({ range: '24h' }, new Date(Date.UTC(2026, 9, 10, 15)));
    expect(aligned.buckets).toHaveLength(24);
    expect(aligned.buckets.every((b) => !b.partial)).toBe(true);
    expect(Date.parse(aligned.buckets.at(-1)!.start)).toBe(aligned.window.end - HOUR);
  });

  it('maps explicit ranges to whole days, including the requested end date', () => {
    const r = parseRange({ from: '2026-01-01', to: '2026-01-03' }, NOW);
    expect(r.bounds).toEqual({
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-04T00:00:00.000Z',
    });
    expect(r.buckets).toEqual([
      { start: '2026-01-01T00:00:00.000Z', partial: false },
      { start: '2026-01-02T00:00:00.000Z', partial: false },
      { start: '2026-01-03T00:00:00.000Z', partial: false },
    ]);
    expect(r.window).toEqual({
      start: Date.UTC(2026, 0, 1),
      end: Date.UTC(2026, 0, 4),
      prevStart: Date.UTC(2025, 11, 29),
    });
  });

  it('rejects invalid, impossible or absurd dates with 4xx errors', () => {
    const bad: Array<Record<string, unknown>> = [
      { from: '2026-01-03', to: '2026-01-01' },
      { from: '2026-01-01' },
      { from: '2020-01-01', to: '2026-01-01' },
      { from: '0000-01-01', to: '0000-01-02' },
      { from: '1969-12-31', to: '1970-01-01' },
      { from: '2026-02-31', to: '2026-03-01' },
      { from: '9999-01-01', to: '9999-01-02' },
      { range: '1y' },
      { range: ['7d'] },
    ];
    for (const query of bad) {
      expect(() => parseRange(query, NOW), JSON.stringify(query)).toThrow(
        expect.objectContaining({ status: 400 }),
      );
    }
  });

  it('fills missing buckets without losing partial markers', () => {
    const buckets = [
      { start: 'a', partial: true },
      { start: 'b', partial: false },
    ];
    expect(fillBuckets(buckets, [{ start: 'b', n: 2 }], (start) => ({ start, n: 0 }))).toEqual([
      { start: 'a', n: 0, partial: true },
      { start: 'b', n: 2, partial: false },
    ]);
  });
});

describe('UTC date validation', () => {
  it.each(['2026-02-31', '2025-02-29', '2026-04-31', '2026-2-01', '2026-01-01Z'])(
    'rejects impossible or malformed calendar dates (%s) in the dashboard and assistant',
    (date) => {
      expect(parseUtcDay(date)).toBeNull();
      expect(() => parseRange({ from: date, to: date }, NOW)).toThrow(
        expect.objectContaining({ status: 400 }),
      );
      expect(() => resolveWindow({ from: date }, NOW.getTime())).toThrow(ToolInputError);
    },
  );

  it('accepts a real leap day', () => {
    const start = Date.UTC(2024, 1, 29);
    expect(parseUtcDay('2024-02-29')).toBe(start);
    expect(resolveWindow({ from: '2024-02-29' }, NOW.getTime())).toMatchObject({
      start,
      end: start + DAY,
    });
  });
});

describe('personParams', () => {
  it('only enables the anonymous-id branch for UUID person ids', () => {
    expect(personParams('user_42')).toEqual({
      person: 'user_42',
      anon: '00000000-0000-0000-0000-000000000000',
      anonOk: 0,
    });
    expect(personParams('5B1C3F2E-8F6A-4C1D-9E2B-1A2B3C4D5E6F')).toMatchObject({
      anon: '5b1c3f2e-8f6a-4c1d-9e2b-1a2b3c4d5e6f',
      anonOk: 1,
    });
  });
});

describe('splitStatements', () => {
  it('splits on end-of-line semicolons and drops comments', () => {
    const sql =
      "-- header\nCREATE TABLE a (x UInt8) ENGINE = Memory;\n\n-- note\nSELECT 1;\nSELECT ';' AS s;\n";
    expect(splitStatements(sql)).toEqual([
      'CREATE TABLE a (x UInt8) ENGINE = Memory',
      'SELECT 1',
      "SELECT ';' AS s",
    ]);
  });
});

describe('loadConfig', () => {
  it('uses local defaults', () => {
    const c = loadConfig({});
    expect(c.port).toBe(7001);
    expect(c.webOrigin).toBe('http://localhost:7002');
    expect(c.cookieSecure).toBe(false);
    expect(c.trustProxy).toBe(false);
  });

  it('accepts a hop count or proxy CIDR list for TRUST_PROXY, never a blanket true', () => {
    expect(loadConfig({ TRUST_PROXY: '1' }).trustProxy).toBe(1);
    expect(loadConfig({ TRUST_PROXY: '10.0.0.0/8, 127.0.0.1' }).trustProxy).toEqual([
      '10.0.0.0/8',
      '127.0.0.1',
    ]);
    expect(loadConfig({ TRUST_PROXY: 'false' }).trustProxy).toBe(false);
    expect(() => loadConfig({ TRUST_PROXY: 'true' })).toThrow(ConfigError);
    expect(() => loadConfig({ TRUST_PROXY: '50' })).toThrow(ConfigError);
  });

  it('fails fast on invalid values', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(ConfigError);
    expect(() => loadConfig({ COOKIE_SECURE: 'yes' })).toThrow(ConfigError);
    expect(() => loadConfig({ WEB_ORIGIN: 'http://localhost:7002/path' })).toThrow(ConfigError);
    expect(() => loadConfig({ LOG_LEVEL: 'loud' })).toThrow(ConfigError);
  });
});
