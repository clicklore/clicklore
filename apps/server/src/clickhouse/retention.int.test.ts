import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeServices, createServices, type Services } from '../app';
import { loadConfig } from '../config';
import { runMigrations } from '../migrations';
import { integrationInfra } from '../testing/infra';
import { select } from './client';
import { RETENTION_TABLES, ttlDays } from './retention';

/**
 * Retention through the boot path (`runMigrations` with a retention config) on real ClickHouse.
 * This is the dev database, so every TTL used here is long enough (10+ years) to drop nothing.
 */

const config = { ...loadConfig(), logLevel: 'silent' as const };
const reachable = await integrationInfra(config);

interface TableInfo {
  name: string;
  partition_key: string;
  engine_full: string;
}

describe.skipIf(!reachable)('retention (integration)', () => {
  let services: Services;
  const log: string[] = [];
  const migrate = (rawDays: number, rollupDays: number) =>
    runMigrations(services.pg, services.ch, {
      retention: { rawDays, rollupDays },
      log: (m) => log.push(m),
    });
  const tables = async () => {
    const rows = await select<TableInfo>(
      services.ch,
      `SELECT name, partition_key, engine_full FROM system.tables
       WHERE database = currentDatabase() AND name IN {tables:Array(String)}`,
      { tables: RETENTION_TABLES.map((t) => t.table) },
    );
    return Object.fromEntries(rows.map((r) => [r.name, r]));
  };
  const ttls = async () =>
    Object.fromEntries(Object.entries(await tables()).map(([n, t]) => [n, ttlDays(t.engine_full)]));

  beforeAll(async () => {
    services = createServices(config);
  });
  afterAll(async () => {
    // leave the tables as the configured server would
    await migrate(config.retention.rawDays, config.retention.rollupDays);
    await closeServices(services);
  }, 30_000);

  it('partitions every retained table by month and drops only whole parts', async () => {
    await migrate(3650, 0);
    for (const [name, t] of Object.entries(await tables())) {
      expect(t.partition_key, name).toMatch(/^toYYYYMM\(/);
      expect(t.engine_full, name).toContain('ttl_only_drop_parts = 1');
      expect(t.engine_full, name).toContain('materialize_ttl_recalculate_only = 1');
    }
  }, 30_000);

  it('applies the configured days and changes them when the config changes', async () => {
    await migrate(3650, 0);
    expect(await ttls()).toEqual({
      events: 3650,
      sessions: 3650,
      person_daily: 3650,
      element_daily: 0,
      page_daily: 0,
      project_daily: 0,
      project_hourly: 0,
    });

    log.length = 0;
    await migrate(4000, 8000);
    expect(await ttls()).toEqual({
      events: 4000,
      sessions: 4000,
      person_daily: 4000,
      element_daily: 8000,
      page_daily: 8000,
      project_daily: 8000,
      project_hourly: 8000,
    });
    expect(log).toContain('ClickHouse retention: events 3650 days -> 4000 days');
    expect(log).toContain('ClickHouse retention: project_daily forever -> 8000 days');

    // unchanged config: nothing to do
    log.length = 0;
    await migrate(4000, 8000);
    expect(log).toEqual([]);

    // 0 removes the TTL
    await migrate(0, 0);
    expect(Object.values(await ttls())).toEqual(RETENTION_TABLES.map(() => 0));
  }, 30_000);

  it('leaves TTLs alone when no retention is given (tests, seed)', async () => {
    await migrate(4500, 0);
    await runMigrations(services.pg, services.ch);
    expect((await ttls()).events).toBe(4500);
  }, 30_000);
});
