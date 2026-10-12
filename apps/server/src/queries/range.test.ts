import { describe, expect, it } from 'vitest';
import { splitStatements } from '../clickhouse/migrate';
import { ConfigError, loadConfig } from '../config';
import { fillDays, parseRange } from './range';
import { personParams } from './sessions';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date(Date.UTC(2026, 9, 10, 15, 30));

describe('parseRange', () => {
  it('defaults to 30 days: chart days end today, KPI window is exact', () => {
    const r = parseRange({}, NOW);
    expect(r.from).toBe('2026-09-11');
    expect(r.to).toBe('2026-10-10');
    expect(r.days).toHaveLength(30);
    expect(r.window).toEqual({
      start: NOW.getTime() - 30 * DAY,
      end: NOW.getTime(),
      prevStart: NOW.getTime() - 60 * DAY,
    });
  });

  it('compares equally long windows even early in the UTC day', () => {
    const earlyMorning = new Date(Date.UTC(2026, 9, 10, 1, 0));
    const { window } = parseRange({ range: '7d' }, earlyMorning);
    expect(window.end - window.start).toBe(7 * DAY);
    expect(window.start - window.prevStart).toBe(7 * DAY);
    expect(window.end).toBe(earlyMorning.getTime());
  });

  it('treats 24h as exactly 24 hours, charted over the two days it touches', () => {
    const r = parseRange({ range: '24h' }, NOW);
    expect(r.window.end - r.window.start).toBe(DAY);
    expect(r.window.start - r.window.prevStart).toBe(DAY);
    expect(r.days).toEqual(['2026-10-09', '2026-10-10']);
  });

  it('maps explicit ranges to whole days', () => {
    const r = parseRange({ from: '2026-01-01', to: '2026-01-03' }, NOW);
    expect(r.days).toEqual(['2026-01-01', '2026-01-02', '2026-01-03']);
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

  it('fills missing days', () => {
    const filled = fillDays(['a', 'b', 'c'], [{ day: 'b', n: 2 }], (day) => ({ day, n: 0 }));
    expect(filled).toEqual([
      { day: 'a', n: 0 },
      { day: 'b', n: 2 },
      { day: 'c', n: 0 },
    ]);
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
