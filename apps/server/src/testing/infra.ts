import type { Config } from '../config';
import { createPostgres } from '../db/client';

/**
 * Whether ClickHouse and Postgres are up for the integration suites. A plain `vitest` run skips
 * them when the infra is down; CI and `pnpm test:int` fail instead, so a skipped suite can never
 * pass for a tested one.
 */
export async function integrationInfra(
  config: Pick<Config, 'clickhouse' | 'databaseUrl'>,
): Promise<boolean> {
  const reachable = await reach(config);
  if (!reachable && (process.env.CI || process.env.npm_lifecycle_event === 'test:int')) {
    throw new Error('Integration tests need ClickHouse and Postgres: run `pnpm infra:up` first.');
  }
  return reachable;
}

async function reach(config: Pick<Config, 'clickhouse' | 'databaseUrl'>): Promise<boolean> {
  try {
    const ping = await fetch(`${config.clickhouse.url.replace(/\/$/, '')}/ping`, {
      signal: AbortSignal.timeout(1000),
    });
    if (!ping.ok) return false;
    const pg = createPostgres(config.databaseUrl, { max: 1 });
    try {
      await pg.sql`SELECT 1`.execute();
      return true;
    } finally {
      await pg.close();
    }
  } catch {
    return false;
  }
}
