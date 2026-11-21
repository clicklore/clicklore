// CLI entry: `pnpm --filter @clicklore/server seed [--events] [--force]`
//   (no flags)  demo user demo@clicklore.dev / clicklore-demo + projects with fixed local keys
//   --events    ~30 days of synthetic traffic for the Playground project
//   --force     wipe the Playground project's analytics data before generating events
//   --allow-production  run even with NODE_ENV=production (creates a publicly known login!)
// Development only: not part of the build or the release image.
import { createClickHouse, select } from './clickhouse/client';
import { Writer } from './clickhouse/writer';
import { loadConfig, loadDotEnv } from './config';
import { createPostgres } from './db/client';
import { IngestService } from './ingest/service';
import { runMigrations } from './migrations';
import { DEMO_EMAIL, DEMO_PASSWORD, ensureDemoAccount, seedRefusal } from './seed/account';
import { generateTraffic } from './seed/demo-traffic';

const ANALYTICS_TABLES = [
  'events',
  'elements',
  'persons',
  'element_daily',
  'page_daily',
  'project_daily',
  'project_hourly',
  'person_daily',
  'sessions',
];
const CONCURRENCY = 250;

loadDotEnv();
const args = new Set(process.argv.slice(2));
const refusal = seedRefusal(process.env, args);
if (refusal) {
  console.error(refusal);
  process.exit(1);
}
const config = loadConfig();
const pg = createPostgres(config.databaseUrl, { max: 2 });
const ch = createClickHouse(config.clickhouse);
const writer = new Writer(ch, { maxRows: 20_000 });

try {
  await runMigrations(pg, ch);
  const account = await ensureDemoAccount(pg.db);
  console.log(`✓ ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  console.log(`✓ projects: ${JSON.stringify(account.projects)}`);

  if (args.has('--events')) {
    const projectId = account.projects.cl_dev_playground;
    const [existing] = await select<{ n: number }>(
      ch,
      'SELECT count() AS n FROM project_daily WHERE project_id = {project:UInt32}',
      { project: projectId },
    );
    if (existing && existing.n > 0 && !args.has('--force')) {
      console.log('• Playground already has events; re-run with --force to regenerate');
    } else {
      if (args.has('--force')) await wipeProject(projectId);
      await seedEvents(projectId);
    }
  }
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await writer.flush();
  await Promise.allSettled([pg.close(), ch.close()]);
}

async function wipeProject(projectId: number): Promise<void> {
  for (const table of ANALYTICS_TABLES) {
    await ch.command({
      query: `ALTER TABLE ${table} DELETE WHERE project_id = {project:UInt32}`,
      query_params: { project: projectId },
      clickhouse_settings: { mutations_sync: '2' },
    });
  }
  console.log('✓ wiped existing Playground data');
}

async function seedEvents(projectId: number): Promise<void> {
  const started = Date.now();
  const batches = generateTraffic({ days: 30, people: 220, now: Date.now() });
  const service = new IngestService(writer);
  let events = 0;
  let dropped = 0;
  for (let i = 0; i < batches.length; i += CONCURRENCY) {
    const results = await Promise.all(
      batches.slice(i, i + CONCURRENCY).map((b) =>
        service.ingest(b.batch, {
          projectId,
          browser: b.browser,
          os: b.os,
          device: b.device,
          country: b.country,
          now: b.receivedAt,
          backfill: true,
        }),
      ),
    );
    for (const r of results) {
      events += r.accepted;
      dropped += r.dropped;
    }
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `✓ ${events} events in ${batches.length} sessions (${dropped} dropped) in ${seconds}s`,
  );
}
