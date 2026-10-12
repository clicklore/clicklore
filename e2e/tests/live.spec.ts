import type { ProjectsResponse } from '@clicklore/protocol/api';
import { expect, type Page, test } from '@playwright/test';

const DASHBOARD = 'http://localhost:7002';

/** Sends whatever the SDK has queued right now (it otherwise flushes every few seconds). */
async function flushSdk(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

test('streams clicks from the app into the Live page in real time', async ({ browser }) => {
  const dashboard = await browser.newContext();
  const email = `live-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@clicklore.test`;
  const signup = await dashboard.request.post(`${DASHBOARD}/api/auth/signup`, {
    data: { name: 'Live Watcher', email, password: 'correct-horse-battery-staple' },
  });
  expect(signup.ok(), `signup -> ${signup.status()}`).toBe(true);
  const { projects } = (await (
    await dashboard.request.get(`${DASHBOARD}/api/projects`)
  ).json()) as ProjectsResponse;
  const project = projects[0]!;

  const live = await dashboard.newPage();
  await live.goto(`${DASHBOARD}/p/${project.id}/live`);
  await expect(live.getByRole('status').filter({ hasText: 'Live' })).toBeVisible();
  await expect(live.getByText('Waiting for activity')).toBeVisible();

  // The "app" runs in its own browser context, like a real visitor.
  const visitor = await browser.newContext();
  const app = await visitor.newPage();
  await app.goto(`/?key=${project.key}`);
  await app.getByRole('button', { name: 'Browse projects' }).click();
  await expect(app).toHaveURL(/\/projects$/);
  await flushSdk(app);

  const feed = live.locator('ul[aria-live]');
  await expect(feed.getByText('Browse projects')).toBeVisible({ timeout: 5000 });
  await expect(feed.getByText('/projects', { exact: true }).first()).toBeVisible();
  await expect(live.getByText('Active now')).toBeVisible();
  await expect(
    live.locator('section', { hasText: 'Active now' }).getByText('opened /projects'),
  ).toBeVisible();

  // Friction shows up highlighted, and "Friction only" filters down to it.
  await app.getByRole('button', { name: 'Create project' }).click();
  await app.getByRole('link', { name: 'Settings' }).click();
  await app.getByRole('button', { name: 'Save preferences' }).click({ clickCount: 4, delay: 60 });
  await app.waitForTimeout(1200);
  await flushSdk(app);
  await expect(feed.getByText('rage-clicked')).toBeVisible({ timeout: 5000 });
  await live.getByRole('button', { name: 'Friction only' }).click();
  await expect(feed.getByText('Browse projects')).toHaveCount(0);
  await expect(feed.getByText('rage-clicked')).toBeVisible();

  await visitor.close();
  await dashboard.close();
});
