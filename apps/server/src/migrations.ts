import type { ClickHouseClient } from './clickhouse/client';
import { migrateClickHouse } from './clickhouse/migrate';
import { migratePostgres, type Postgres } from './db/client';

/** Applies Postgres then ClickHouse migrations; returns the ClickHouse files applied. */
export async function runMigrations(pg: Postgres, ch: ClickHouseClient): Promise<string[]> {
  await migratePostgres(pg);
  return migrateClickHouse(ch);
}
