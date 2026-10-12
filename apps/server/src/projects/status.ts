import type { Project, ProjectWithStatus } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';

const EPOCH = '1970-01-01 00:00:00.000';

/** Adds install status (first/last event, 24h volume) to projects with two small rollup queries. */
export async function withStatus(
  ch: ClickHouseClient,
  list: Project[],
): Promise<ProjectWithStatus[]> {
  if (list.length === 0) return [];
  const ids = list.map((p) => p.id);
  const [seen, recent] = await Promise.all([
    select<{ project_id: number; first_ts: string; last_ts: string }>(
      ch,
      `SELECT project_id, min(first_ts) AS first_ts, max(last_ts) AS last_ts
       FROM project_daily
       WHERE project_id IN {ids:Array(UInt32)}
       GROUP BY project_id`,
      { ids },
    ),
    // Whole hours from the hourly rollup (this runs on every dashboard page): the current hour
    // and the 24 before it, so "last 24h" here spans 24-25 hours.
    select<{ project_id: number; n: number }>(
      ch,
      `SELECT project_id, sum(events) AS n
       FROM project_hourly
       WHERE project_id IN {ids:Array(UInt32)}
         AND hour >= toStartOfHour(now() - INTERVAL 1 DAY)
       GROUP BY project_id`,
      { ids },
    ),
  ]);
  const seenBy = new Map(seen.map((r) => [r.project_id, r]));
  const recentBy = new Map(recent.map((r) => [r.project_id, r.n]));
  return list.map((p) => {
    const s = seenBy.get(p.id);
    return {
      ...p,
      firstEventAt: s && s.first_ts !== EPOCH ? chTimeToIso(s.first_ts) : null,
      lastEventAt: s && s.last_ts !== EPOCH ? chTimeToIso(s.last_ts) : null,
      eventsLast24h: recentBy.get(p.id) ?? 0,
    };
  });
}
