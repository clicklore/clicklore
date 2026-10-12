import type { EventType } from '@clicklore/protocol';
import type { LiveResponse } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, msToChTime, select } from '../clickhouse/client';
import { describe, loadDescriptors } from './element-lookup';

const LIVE_LIMIT = 50;

/** Most recent events (last 24h), newest first; `since` (ms epoch) returns only newer ones. */
export async function queryLive(
  ch: ClickHouseClient,
  projectId: number,
  since: number | undefined,
): Promise<LiveResponse> {
  const rows = await select<{
    ts: string;
    type: EventType;
    route: string;
    person: string;
    element_id: number;
  }>(
    ch,
    `SELECT ts, type, route, person, element_id
     FROM events
     WHERE project_id = {project:UInt32}
       AND toDate(ts) >= yesterday()
       AND ts > greatest(now64(3) - INTERVAL 1 DAY, {since:DateTime64(3, 'UTC')})
       AND type != 'impressions'
     ORDER BY ts DESC
     LIMIT {limit:UInt32}`,
    { project: projectId, since: msToChTime(since ?? 0), limit: LIVE_LIMIT },
  );
  const descriptors = await loadDescriptors(
    ch,
    projectId,
    rows.map((r) => r.element_id),
  );
  return {
    events: rows.map((r) => ({
      ts: chTimeToIso(r.ts),
      type: r.type,
      route: r.route,
      personId: r.person,
      element: r.element_id === 0 ? null : describe(descriptors, r.element_id),
    })),
  };
}
