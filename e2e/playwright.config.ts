import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end: a real browser drives the playground, the SDK sends batches to the real ingest
 * endpoint, ClickHouse stores them, and assertions read them back through the dashboard API.
 * Requires `pnpm infra:up` (ClickHouse + Postgres) and a browser (`pnpm --filter @clicklore/e2e
 * exec playwright install chromium`). Run with `pnpm test:e2e`, which builds what the dev servers
 * load from `dist` first.
 */
const ci = !!process.env.CI;

export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: 'http://localhost:7003',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'pnpm --filter @clicklore/server dev',
      url: 'http://localhost:7001/healthz',
      reuseExistingServer: !ci,
      timeout: 90_000,
      cwd: '..',
    },
    {
      command: 'pnpm --filter @clicklore/web dev',
      url: 'http://localhost:7002/login',
      reuseExistingServer: !ci,
      timeout: 120_000,
      cwd: '..',
    },
    {
      command: 'pnpm --filter @clicklore/playground dev',
      url: 'http://localhost:7003',
      reuseExistingServer: !ci,
      timeout: 90_000,
      cwd: '..',
    },
  ],
});
