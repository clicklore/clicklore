import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../config';
import { ttlDays } from './retention';

// `engine_full` as ClickHouse 26.3 reports it
const withTtl =
  'MergeTree PARTITION BY toYYYYMM(ts) ORDER BY (project_id, toDate(ts), type, element_id, ts) ' +
  'TTL toDateTime(ts) + toIntervalDay(395) SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1';
const withoutTtl =
  'AggregatingMergeTree PARTITION BY toYYYYMM(day) ORDER BY (project_id, day) ' +
  'SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1';

describe('ttlDays', () => {
  it('reads the days of a TTL written by applyRetention', () => {
    expect(ttlDays(withTtl)).toBe(395);
    expect(
      ttlDays(withTtl.replace(' SETTINGS index_granularity = 8192, ttl_only_drop_parts = 1', '')),
    ).toBe(395);
  });

  it('is 0 without a TTL', () => {
    expect(ttlDays(withoutTtl)).toBe(0);
  });

  it('is null for a TTL it did not write, so that one gets replaced', () => {
    expect(ttlDays(withTtl.replace('toIntervalDay(395)', 'toIntervalMonth(13)'))).toBeNull();
    expect(
      ttlDays(withTtl.replace('toIntervalDay(395)', 'toIntervalDay(395) DELETE WHERE x')),
    ).toBeNull();
  });
});

describe('retention config', () => {
  const base = { NODE_ENV: 'production' };

  it('keeps raw data 13 months and rollups forever by default', () => {
    expect(loadConfig(base).retention).toEqual({ rawDays: 395, rollupDays: 0 });
  });

  it('accepts 0 (forever) and explicit days', () => {
    expect(loadConfig({ ...base, RETENTION_DAYS: '0' }).retention.rawDays).toBe(0);
    expect(
      loadConfig({ ...base, RETENTION_DAYS: '90', ROLLUP_RETENTION_DAYS: '730' }).retention,
    ).toEqual({ rawDays: 90, rollupDays: 730 });
  });

  it('rejects rollups that would expire before the raw data', () => {
    expect(() =>
      loadConfig({ ...base, RETENTION_DAYS: '90', ROLLUP_RETENTION_DAYS: '30' }),
    ).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, RETENTION_DAYS: '0', ROLLUP_RETENTION_DAYS: '30' })).toThrow(
      ConfigError,
    );
    expect(() => loadConfig({ ...base, RETENTION_DAYS: '-1' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, RETENTION_DAYS: '1.5' })).toThrow(ConfigError);
  });
});
