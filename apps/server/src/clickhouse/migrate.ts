import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CH_MIGRATIONS_DIR } from '../paths';
import { type ClickHouseClient, select } from './client';

const MIGRATIONS_TABLE = '_migrations';

/**
 * Applies `NNNN_name.sql` files in order, recording each in `_migrations`.
 * Statements inside a file are separated by a semicolon at the end of a line.
 */
export async function migrateClickHouse(
  ch: ClickHouseClient,
  dir: string = CH_MIGRATIONS_DIR,
): Promise<string[]> {
  await ch.command({
    query: `CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (name String, applied_at DateTime DEFAULT now())
            ENGINE = MergeTree ORDER BY name`,
  });
  const applied = new Set(
    (await select<{ name: string }>(ch, `SELECT name FROM ${MIGRATIONS_TABLE}`, {})).map(
      (r) => r.name,
    ),
  );
  const files = (await readdir(dir)).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    for (const statement of splitStatements(await readFile(join(dir, file), 'utf8'))) {
      await ch.command({ query: statement });
    }
    await ch.insert({ table: MIGRATIONS_TABLE, values: [{ name: file }], format: 'JSONEachRow' });
    ran.push(file);
  }
  return ran;
}

export function splitStatements(sql: string): string[] {
  const withoutComments = sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');
  return withoutComments
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
