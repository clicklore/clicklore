import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENT_TYPE_BY_CODE } from '@clicklore/protocol';
import { describe, expect, it } from 'vitest';
import { type IngestContext, normalizeBatch } from './normalize';

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url));
const files = readdirSync(fixtures, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /^batch-\d+\.json$/.test(entry.name))
  .map(({ parentPath, name }) => join(parentPath, name))
  .sort();

// Only assert the fields needed to check the archived payload. The JSON is input from an older
// SDK and should keep testing the original format as today's TypeScript wire types evolve.
interface RecordedBatch {
  i?: string;
  e: { t: string }[];
  el?: unknown[];
  ut?: unknown;
}

const batches = files.map((file) => ({
  name: relative(fixtures, file),
  body: JSON.parse(readFileSync(file, 'utf8')) as RecordedBatch,
}));
const context: IngestContext = {
  projectId: 7,
  browser: 'Chrome',
  os: 'Linux',
  device: 'desktop',
  country: 'PL',
  now: Date.UTC(2030, 0, 1),
};

describe('released SDK wire batches', () => {
  it.each(batches)('accepts every row from $name', ({ body }) => {
    const result = normalizeBatch(body, context);

    expect(result.batchId).toBe(body.i);
    expect(result.dropped).toBe(0);
    expect(result.events).toHaveLength(body.e.length);
    expect(result.elements).toHaveLength(body.el?.length ?? 0);
    expect(result.persons).toHaveLength(body.ut ? 1 : 0);
  });

  it('has an SDK-generated fixture for each event code', () => {
    const recorded = new Set(batches.flatMap(({ body }) => body.e.map(({ t }) => t)));
    for (const code of Object.keys(EVENT_TYPE_BY_CODE)) {
      expect(recorded.has(code), `Missing a fixture for ${code}`).toBe(true);
    }
  });
});
