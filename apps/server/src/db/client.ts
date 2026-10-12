import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { PG_MIGRATIONS_DIR } from '../paths';
import * as schema from './schema';

export type Db = PostgresJsDatabase<typeof schema>;

export interface Postgres {
  db: Db;
  sql: postgres.Sql;
  close(): Promise<void>;
}

export function createPostgres(url: string, options: { max?: number } = {}): Postgres {
  const sql = postgres(url, { max: options.max ?? 10, onnotice: () => {} });
  return {
    db: drizzle(sql, { schema }),
    sql,
    close: () => sql.end({ timeout: 5 }),
  };
}

export async function migratePostgres(pg: Postgres): Promise<void> {
  await migrate(pg.db, { migrationsFolder: PG_MIGRATIONS_DIR });
}
