import type { ClickHouseClient } from './clickhouse/client';
import { migrateClickHouse } from './clickhouse/migrate';
import { applyRetention } from './clickhouse/retention';
import type { RetentionConfig } from './config';
import { migratePostgres, type Postgres } from './db/client';

/** `pg_advisory_lock` key shared by every instance (an arbitrary constant: "clmigr" in hex). */
const MIGRATION_LOCK = 0x636c6d696772;

export interface MigrationOptions {
  /** table TTLs to apply after the migrations; left as they are when omitted */
  retention?: RetentionConfig;
  /** told about TTL changes */
  log?: (message: string) => void;
}

/**
 * Applies Postgres then ClickHouse migrations, then the configured retention (table TTLs), when
 * given; returns the ClickHouse files applied. The server and the `migrate` CLI pass the
 * retention; tests and the seed leave TTLs as they are.
 *
 * Instances starting together would otherwise race through the same migrations (ClickHouse has
 * no transactions to fall back on), so the whole run holds a Postgres advisory lock: the others
 * wait, then find nothing left to do. The lock lives on a reserved connection, so the pool needs
 * at least two (the migrations themselves use another one).
 */
export async function runMigrations(
  pg: Postgres,
  ch: ClickHouseClient,
  options: MigrationOptions = {},
): Promise<string[]> {
  const lock = await pg.sql.reserve();
  try {
    await lock`SELECT pg_advisory_lock(${MIGRATION_LOCK})`;
    try {
      await migratePostgres(pg);
      const applied = await migrateClickHouse(ch);
      if (options.retention) {
        const changes = await applyRetention(ch, options.retention);
        for (const c of changes) {
          options.log?.(`ClickHouse retention: ${c.table} ${days(c.from)} -> ${days(c.to)}`);
        }
      }
      return applied;
    } finally {
      await lock`SELECT pg_advisory_unlock(${MIGRATION_LOCK})`;
    }
  } finally {
    lock.release();
  }
}

const days = (n: number) => (n === 0 ? 'forever' : n < 0 ? 'custom TTL' : `${n} days`);
