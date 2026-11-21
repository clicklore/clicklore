// CLI entry: `pnpm --filter @clicklore/server migrate` (the server also migrates on start).
import { createClickHouse } from './clickhouse/client';
import { loadConfig, loadDotEnv } from './config';
import { createPostgres } from './db/client';
import { runMigrations } from './migrations';

loadDotEnv();
const config = loadConfig();
// two connections: one holds the migration lock while the other runs the migrations
const pg = createPostgres(config.databaseUrl, { max: 2 });
const ch = createClickHouse(config.clickhouse);
try {
  const applied = await runMigrations(pg, ch, { retention: config.retention, log: console.log });
  console.log(
    applied.length
      ? `ClickHouse migrations applied: ${applied.join(', ')}`
      : 'ClickHouse up to date',
  );
  console.log('Postgres up to date');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([pg.close(), ch.close()]);
}
