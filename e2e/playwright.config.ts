import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end: a real browser drives the playground, the SDK sends batches to the real ingest
 * endpoint, ClickHouse stores them, and assertions read them back through the dashboard API.
 * Requires `pnpm infra:up` (ClickHouse + Postgres).
 */
export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:7003',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'pnpm --filter @clicklore/server dev',
      url: 'http://localhost:7001/healthz',
      reuseExistingServer: true,
      timeout: 90_000,
      cwd: '..',
    },
    {
      command: 'pnpm --filter @clicklore/web dev',
      url: 'http://localhost:7002/login',
      reuseExistingServer: true,
      timeout: 120_000,
      cwd: '..',
    },
    {
      command: 'pnpm --filter @clicklore/playground dev',
      url: 'http://localhost:7003',
      reuseExistingServer: true,
      timeout: 90_000,
      cwd: '..',
    },
  ],
});
