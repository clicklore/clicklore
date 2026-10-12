import type { ClickHouseClient } from './clickhouse/client';
import { migrateClickHouse } from './clickhouse/migrate';
import { migratePostgres, type Postgres } from './db/client';

/** `pg_advisory_lock` key shared by every instance (an arbitrary constant: "clmigr" in hex). */
const MIGRATION_LOCK = 0x636c6d696772;

/**
 * Applies Postgres then ClickHouse migrations; returns the ClickHouse files applied.
 *
 * Instances starting together would otherwise race through the same migrations (ClickHouse has
 * no transactions to fall back on), so the whole run holds a Postgres advisory lock: the others
 * wait, then find nothing left to do. The lock lives on a reserved connection, so the pool needs
 * at least two (the migrations themselves use another one).
 */
export async function runMigrations(pg: Postgres, ch: ClickHouseClient): Promise<string[]> {
  const lock = await pg.sql.reserve();
  try {
    await lock`SELECT pg_advisory_lock(${MIGRATION_LOCK})`;
    try {
      await migratePostgres(pg);
      return await migrateClickHouse(ch);
    } finally {
      await lock`SELECT pg_advisory_unlock(${MIGRATION_LOCK})`;
    }
  } finally {
    lock.release();
  }
}
