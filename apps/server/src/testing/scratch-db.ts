import { randomBytes } from 'node:crypto';
import { createPostgres } from '../db/client';

export interface ScratchDatabase {
  /** connection string for the new, empty database */
  url: string;
  drop(): Promise<void>;
}

/**
 * Creates an empty Postgres database next to the one in `databaseUrl`, for integration tests
 * that need a known-empty instance (no users yet, no AI usage today). ClickHouse stays shared.
 */
export async function createScratchDatabase(databaseUrl: string): Promise<ScratchDatabase> {
  const name = `clicklore_scratch_${randomBytes(6).toString('hex')}`;
  const admin = createPostgres(databaseUrl, { max: 1 });
  try {
    await admin.sql.unsafe(`CREATE DATABASE ${name}`);
  } finally {
    await admin.close();
  }
  const url = new URL(databaseUrl);
  url.pathname = `/${name}`;
  return {
    url: url.toString(),
    drop: async () => {
      const cleanup = createPostgres(databaseUrl, { max: 1 });
      try {
        await cleanup.sql.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await cleanup.close();
      }
    },
  };
}
