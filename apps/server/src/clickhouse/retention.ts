import type { RetentionConfig } from '../config';
import { type ClickHouseClient, select } from './client';

/**
 * Configurable retention as ClickHouse table TTLs.
 *
 * A SQL migration cannot carry a configured interval, so this runs after the migrations on every
 * start and changes a table's TTL only when it differs from the configuration. Every table here is
 * partitioned by month and has `ttl_only_drop_parts = 1` (migration 0004): ClickHouse drops a
 * whole part once its newest row has expired, instead of rewriting parts to delete rows. Data is
 * therefore kept for the configured days plus up to one month. `materialize_ttl_recalculate_only`
 * makes a TTL change read only the TTL column of existing parts.
 *
 * - raw (`RETENTION_DAYS`, default 395): `events`, `sessions`, and `person_daily`, which holds
 *   user ids and therefore goes with the raw data rather than the anonymous rollups.
 * - rollups (`ROLLUP_RETENTION_DAYS`, default 0 = forever): element, page and project totals.
 *   They hold no personal data, are a few rows per route/element per day, and keep long-range
 *   trends working after the raw events are gone.
 * - `elements` and `persons` have no TTL: they are dimension tables keyed by id (one row per
 *   element / identified user, deduplicated by ReplacingMergeTree, which only merges within a
 *   partition, so they cannot be partitioned by time). Erasing a person is a separate feature.
 */

interface TableRetention {
  table: string;
  /** the Date/DateTime column the table is partitioned by month on */
  column: string;
  kind: keyof RetentionConfig;
}

export const RETENTION_TABLES: readonly TableRetention[] = [
  { table: 'events', column: 'ts', kind: 'rawDays' },
  { table: 'sessions', column: 'start_ts', kind: 'rawDays' },
  { table: 'person_daily', column: 'day', kind: 'rawDays' },
  { table: 'element_daily', column: 'day', kind: 'rollupDays' },
  { table: 'page_daily', column: 'day', kind: 'rollupDays' },
  { table: 'project_daily', column: 'day', kind: 'rollupDays' },
  { table: 'project_hourly', column: 'hour', kind: 'rollupDays' },
];

export interface RetentionChange {
  table: string;
  from: number;
  to: number;
}

/**
 * The days of a table's TTL as written by `applyRetention`, read from `system.tables.engine_full`
 * (`... TTL toDateTime(ts) + toIntervalDay(395) SETTINGS ...`): 0 without a TTL, null for a TTL
 * this code did not write (which is then replaced).
 */
export function ttlDays(engineFull: string): number | null {
  const ttl = /\sTTL\s(.+?)(?:\sSETTINGS\s|$)/s.exec(engineFull)?.[1];
  if (ttl === undefined) return 0;
  const days = /^toDateTime\(\w+\) \+ toIntervalDay\((\d+)\)$/.exec(ttl.trim())?.[1];
  return days === undefined ? null : Number(days);
}

/** Brings every table's TTL in line with `config`; returns what changed. */
export async function applyRetention(
  ch: ClickHouseClient,
  config: RetentionConfig,
): Promise<RetentionChange[]> {
  const rows = await select<{ name: string; engine_full: string }>(
    ch,
    `SELECT name, engine_full FROM system.tables
     WHERE database = currentDatabase() AND name IN {tables:Array(String)}`,
    { tables: RETENTION_TABLES.map((t) => t.table) },
  );
  const current = new Map(rows.map((r) => [r.name, ttlDays(r.engine_full)]));
  const changes: RetentionChange[] = [];
  for (const { table, column, kind } of RETENTION_TABLES) {
    const days = config[kind];
    const from = current.get(table);
    if (from === undefined) throw new Error(`retention: table ${table} does not exist`);
    if (from === days) continue;
    if (!Number.isInteger(days) || days < 0) throw new Error(`retention: invalid days ${days}`);
    // DDL takes no query parameters; the table and column come from the list above and `days`
    // is a checked integer.
    await ch.command({
      query:
        days === 0
          ? `ALTER TABLE ${table} REMOVE TTL`
          : `ALTER TABLE ${table} MODIFY TTL toDateTime(${column}) + toIntervalDay(${days})`,
    });
    changes.push({ table, from: from ?? -1, to: days });
  }
  return changes;
}
