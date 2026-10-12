import type {
  ElementRow,
  ElementsResponse,
  FrictionResponse,
  InputsResponse,
  PagesResponse,
  PeopleResponse,
  ProjectsResponse,
} from '@clicklore/protocol/api';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

const API = 'http://localhost:7001';

async function getJson<T>(request: APIRequestContext, path: string): Promise<T> {
  const res = await request.get(`${API}${path}`);
  expect(res.ok(), `${path} -> ${res.status()}`).toBe(true);
  return (await res.json()) as T;
}

/** A fresh account gets its own workspace and project, so every run starts from empty data. */
async function freshProject(request: APIRequestContext) {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@clicklore.test`;
  const res = await request.post(`${API}/api/auth/signup`, {
    data: { name: 'E2E Runner', email, password: 'correct-horse-battery-staple' },
  });
  expect(res.ok(), `signup -> ${res.status()} ${await res.text()}`).toBe(true);
  const { projects } = await getJson<ProjectsResponse>(request, '/api/projects');
  expect(projects.length).toBeGreaterThan(0);
  return projects[0]!;
}

async function useTheProduct(page: Page) {
  await page.getByRole('button', { name: 'Sign in as Jane' }).click();

  // Home: a working CTA and a fake button (dead click).
  await page.getByText('Watch demo').click();
  await page.getByRole('button', { name: 'Browse projects' }).click();
  await expect(page).toHaveURL(/\/projects$/);

  // Projects: search, start a form and leave it unfinished (form abandon), open a row.
  await page.getByPlaceholder('Search projects').fill('relaunch');
  await page.getByPlaceholder('Search projects').press('Enter'); // committed search -> field value
  await page.getByPlaceholder('Search projects').fill('');
  await page.getByLabel('Name').fill('Ne');
  await page.getByRole('link', { name: 'Open Mobile onboarding' }).click();
  await expect(page).toHaveURL(/\/projects\/1043$/);

  // Project: tabs, an error, a slow handler, a failing request.
  await page.getByRole('tab', { name: 'Activity' }).click();
  await page.getByRole('button', { name: 'Export CSV' }).click();
  await page.getByRole('button', { name: 'Generate report' }).click();
  await expect(page.getByText(/Report generated/)).toBeVisible();
  await page.getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByText('Could not archive the project.')).toBeVisible();

  // Settings: invalid email (field error), a button that does nothing (rage + dead clicks).
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByPlaceholder('you@acme.io').fill('jane@gmail.com');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Use your @acme.io address.')).toBeVisible();
  await page.getByRole('button', { name: 'Save preferences' }).click({ clickCount: 4, delay: 80 });
  await page.waitForTimeout(1300); // let the dead-click and rage windows close

  // Billing: failing upgrade, then bounce straight back (quick back).
  await page.getByRole('link', { name: 'Billing' }).click();
  await page.getByRole('button', { name: 'Upgrade to Pro' }).click();
  await expect(page.getByText(/Payment provider unavailable/)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
}

function byLabel(rows: ElementRow[], label: string): ElementRow {
  const row = rows.find((r) => r.label === label);
  expect(row, `element "${label}" in ${rows.map((r) => r.label).join(', ')}`).toBeDefined();
  return row!;
}

test('captures clicks, impressions, identity and friction from a real browser', async ({
  page,
  request,
}) => {
  const project = await freshProject(request);
  await page.goto(`/?key=${project.key}`);
  await useTheProduct(page);
  await page.close({ runBeforeUnload: true }); // pagehide -> sendBeacon flush

  const base = `/api/projects/${project.id}`;
  let elements: ElementsResponse = { rows: [], total: 0 };
  await expect
    .poll(async () => {
      elements = await getJson<ElementsResponse>(request, `${base}/elements?range=24h&limit=200`);
      return elements.rows.find((r) => r.label === 'Save preferences')?.friction.dead_click ?? 0;
    })
    .toBeGreaterThan(0);

  // Build-time annotation: component + source location on every annotated element.
  const savePrefs = byLabel(elements.rows, 'Save preferences');
  expect(savePrefs.component).toBe('SettingsPage');
  expect(savePrefs.source).toMatch(/^src\/pages\/Settings\.tsx:\d+$/);
  expect(savePrefs.clicks).toBe(4);
  expect(savePrefs.friction.rage_click).toBe(1);
  expect(savePrefs.friction.dead_click).toBe(1);

  expect(byLabel(elements.rows, 'Export CSV').friction.error_click).toBe(1);
  expect(byLabel(elements.rows, 'Archive project').friction.failed_action).toBe(1);
  expect(byLabel(elements.rows, 'Upgrade to Pro').friction.failed_action).toBe(1);
  expect(byLabel(elements.rows, 'Generate report').friction.slow_interaction).toBe(1);
  expect(byLabel(elements.rows, 'Watch demo').friction.dead_click).toBe(1);
  expect(byLabel(elements.rows, 'Work email').friction.field_error).toBeGreaterThanOrEqual(1);

  // Rows rendered from a list share one identity; the clicked one carries its own caption.
  const openRows = elements.rows.filter((r) => r.source?.startsWith('src/pages/Projects.tsx'));
  expect(openRows.filter((r) => r.kind === 'link')).toHaveLength(1);

  // Seen on every page, never clicked.
  const unused = await getJson<ElementsResponse>(
    request,
    `${base}/elements?range=24h&filter=unused`,
  );
  const invite = byLabel(unused.rows, 'Invite teammates');
  expect(invite.clicks).toBe(0);
  expect(invite.impressions).toBeGreaterThanOrEqual(4);

  const friction = await getJson<FrictionResponse>(request, `${base}/friction?range=24h`);
  for (const type of [
    'rage_click',
    'dead_click',
    'error_click',
    'failed_action',
    'slow_interaction',
    'field_error',
  ] as const) {
    expect(friction.totals[type], type).toBeGreaterThan(0);
  }

  const pages = await getJson<PagesResponse>(request, `${base}/pages?range=24h`);
  const routes = pages.rows.map((r) => r.route);
  expect(routes).toEqual(
    expect.arrayContaining(['/', '/projects', '/projects/:id', '/settings', '/billing']),
  );
  expect(pages.rows.find((r) => r.route === '/billing')?.quickBacks).toBe(1);

  // Captured values (the playground opts in with captureInputValues).
  const inputs = await getJson<InputsResponse>(request, `${base}/inputs?range=24h`);
  const search = inputs.rows.find((r) => r.element.label === 'Search projects');
  expect(search?.topValues.map((v) => v.value)).toContain('relaunch');

  const people = await getJson<PeopleResponse>(request, `${base}/people?range=24h`);
  const jane = people.rows.find((p) => p.userId === 'user_jane');
  expect(jane?.traits).toMatchObject({ email: 'jane@acme.io', plan: 'pro' });
  expect(jane?.clicks).toBeGreaterThan(10);
});
