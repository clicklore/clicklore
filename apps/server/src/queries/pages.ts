import type { PageRow, PagesResponse } from '@clicklore/protocol/api';
import { type ClickHouseClient, select } from '../clickhouse/client';
import type { DayRange } from './range';
import { pageSource } from './rollups';
import { rangeParams } from './sql';

interface Row {
  route: string;
  n_views: number;
  n_visitors: number;
  n_leaves: number;
  total_duration: number;
  total_scroll: number;
  n_quick_backs: number;
  n_errors: number;
  n_friction: number;
}

export async function queryPages(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  limit = 200,
): Promise<PagesResponse> {
  const rows = await select<Row>(
    ch,
    `SELECT route,
            sum(views) AS n_views,
            uniqMerge(visitors) AS n_visitors,
            sum(leaves) AS n_leaves,
            sum(duration_ms) AS total_duration,
            sum(scroll_sum) AS total_scroll,
            sum(quick_backs) AS n_quick_backs,
            sum(errors) AS n_errors,
            sum(friction) AS n_friction
     FROM ${pageSource(range)}
     GROUP BY route
     HAVING n_views > 0 OR n_friction > 0 OR n_errors > 0
     ORDER BY n_views DESC, route
     LIMIT {limit:UInt32}`,
    { ...rangeParams(projectId, range), limit },
  );
  return { range: range.bounds, rows: rows.map(toPageRow) };
}

function toPageRow(r: Row): PageRow {
  return {
    route: r.route,
    views: r.n_views,
    visitors: r.n_visitors,
    avgDurationMs: r.n_leaves === 0 ? 0 : Math.round(r.total_duration / r.n_leaves),
    avgScrollDepth: r.n_leaves === 0 ? 0 : Math.round(r.total_scroll / r.n_leaves),
    quickBacks: r.n_quick_backs,
    errors: r.n_errors,
    friction: r.n_friction,
  };
}
