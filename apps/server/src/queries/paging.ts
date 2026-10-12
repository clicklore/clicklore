import { type ClickHouseClient, select } from '../clickhouse/client';

/**
 * Total row count for a paged query whose page rows carry `count() OVER () AS total`. A page past
 * the end has no row to carry the window count, so the total is counted separately then.
 */
export async function pageTotal(
  ch: ClickHouseClient,
  rows: ReadonlyArray<{ total: number }>,
  offset: number,
  aggregate: string,
  params: Record<string, unknown>,
): Promise<number> {
  if (rows[0]) return rows[0].total;
  if (offset === 0) return 0;
  const [row] = await select<{ n: number }>(ch, `SELECT count() AS n FROM (${aggregate})`, params);
  return row?.n ?? 0;
}
