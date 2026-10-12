// Fails when the script-tag bundle grows past its budget. Run after `pnpm build`.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const BUDGET_BYTES = 12 * 1024;
const file = new URL('../dist/clicklore.js', import.meta.url);
const size = gzipSync(readFileSync(file), { level: 9 }).length;
const kb = (n) => `${(n / 1024).toFixed(2)} KB`;
console.log(`clicklore.js: ${kb(size)} gzip (budget ${kb(BUDGET_BYTES)})`);
if (size > BUDGET_BYTES) process.exit(1);
