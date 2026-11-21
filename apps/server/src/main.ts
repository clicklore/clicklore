import { buildApp, closeServices, createServices } from './app';
import { loadConfig, loadDotEnv } from './config';
import { runMigrations } from './migrations';

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const services = createServices(config);
  await runMigrations(services.pg, services.ch, { retention: config.retention, log: console.log });
  const app = await buildApp(config, services, { backgroundJobs: true });

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'shutting down');
    const timer = setTimeout(() => process.exit(1), 10_000);
    timer.unref();
    await app.close(); // stop accepting requests, wait for in-flight ones
    await closeServices(services); // flush buffered rows
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
