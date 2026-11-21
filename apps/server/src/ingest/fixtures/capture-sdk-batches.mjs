// Run from the e2e package. All browser requests are intercepted locally.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const output = process.argv[2];
if (!output) throw new Error('Pass an empty output directory for the new fixture set.');

const { chromium, expect } = createRequire(join(process.cwd(), 'package.json'))('@playwright/test');
const sdk = await readFile(
  new URL('../../../../../packages/browser/dist/clicklore.js', import.meta.url),
  'utf8',
);
const origin = 'https://app.example.test';
const html = `<!doctype html>
<meta charset="utf-8">
<title>Project settings</title>
<script src="/sdk/clicklore.js" data-key="cl_fixture" defer></script>
<button id="save" data-cl="*Project src/Project.tsx:24 #abc123">Save changes</button>
<button id="retry" data-track="retry-export">Retry export</button>
<button id="preview" data-track="preview">Preview</button>
<form data-track="search-form">
  <input id="search" type="search" aria-label="Search notes" required data-cl-capture>
</form>
<form id="filter" data-track="filter-form">
  <button>Apply filters</button>
</form>
<p id="reference" data-track="project-reference">Project reference</p>
<script>
  window.clicklore = { q: [sdk => {
    sdk.group('org', 'studio');
    sdk.identify('fixture-user', { plan: 'team', seats: 3 });
    sdk.track('project-opened', { entry: 'settings', returning: true });
  }] };
  document.querySelector('#save').onclick = () => {
    document.querySelector('#save').textContent = 'Save again';
    void fetch('/api/projects/123456', { method: 'PUT' });
    throw new Error('Could not save project');
  };
  document.querySelector('#preview').onclick = () => {
    const until = performance.now() + 600;
    while (performance.now() < until) {}
  };
  document.querySelector('#filter').onsubmit = event => event.preventDefault();
</script>`;

const browser = await chromium.launch();
const batches = [];
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, timezoneId: 'UTC' });
  await page.clock.install({ time: new Date('2026-10-10T12:00:00Z') });
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    switch (url.pathname) {
      case '/projects/123456':
        return route.fulfill({ contentType: 'text/html', body: html });
      case '/sdk/clicklore.js':
        return route.fulfill({ contentType: 'text/javascript', body: sdk });
      case '/api/projects/123456':
        return route.fulfill({ status: 503 });
      case '/v1/b':
        batches.push(request.postDataJSON());
        return route.fulfill({ status: 204 });
      default:
        return route.abort();
    }
  });
  // Keep the intercepted request bodies as JSON, including batches large enough for gzip.
  await page.addInitScript(() => {
    window.CompressionStream = undefined;
  });
  await page.goto(`${origin}/projects/123456?utm_source=docs&utm_medium=example`, {
    referer: 'https://docs.example.test/getting-started',
  });
  await page.locator('#save').click();
  await page.locator('#retry').click({ clickCount: 3, delay: 60 });
  await page.waitForTimeout(1200);
  await page.locator('#preview').click();
  await page.locator('#search').evaluate((el) => el.reportValidity());
  await page.locator('#search').fill('quarterly planning');
  await page.locator('#filter button').click();
  await page.locator('#reference').evaluate((el) => {
    window.getSelection().selectAllChildren(el);
  });
  await page.keyboard.press('ControlOrMeta+c');
  await page.evaluate(() => history.pushState(null, '', '/projects/123456/activity'));
  await page.evaluate(() => history.back());
  await expect.poll(() => new URL(page.url()).pathname).toBe('/projects/123456');
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
  });
  await expect
    .poll(() => batches.flatMap((b) => b.e.map((e) => e.t)))
    .toEqual(
      expect.arrayContaining([
        'ss',
        'pv',
        'pl',
        'ck',
        'rc',
        'dc',
        'ec',
        'fa',
        'si',
        'im',
        'fi',
        'fe',
        'fv',
        'fs',
        'fb',
        'er',
        'qb',
        'cp',
        'cu',
        'id',
      ]),
    );
} finally {
  await browser.close();
}

await mkdir(output, { recursive: true });
for (const [index, batch] of batches.entries()) {
  const file = join(output, `batch-${index + 1}.json`);
  await writeFile(file, `${JSON.stringify(batch, null, 2)}\n`, { flag: 'wx' });
}
