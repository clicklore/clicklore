#!/usr/bin/env node
// Removes build output and caches. Deliberately not `git clean -X`: that would also delete
// ignored local files such as `.env` and API key files.

import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const OUTPUT = ['dist', '.next', '.turbo', 'coverage', 'test-results', 'playwright-report'];

const dirs = [ROOT, join(ROOT, 'e2e')];
for (const group of ['apps', 'packages']) {
  for (const entry of readdirSync(join(ROOT, group), { withFileTypes: true })) {
    if (entry.isDirectory()) dirs.push(join(ROOT, group, entry.name));
  }
}
for (const dir of dirs) {
  for (const name of OUTPUT) rmSync(join(dir, name), { recursive: true, force: true });
}
console.log(`cleaned ${dirs.length} directories`);
