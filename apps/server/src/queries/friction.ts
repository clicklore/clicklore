import { FRICTION_TYPES, type FrictionType } from '@clicklore/protocol';
import type { FrictionCounts, FrictionIssue, FrictionResponse } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { issueDetail } from './detail';
import { describe, loadDescriptors } from './element-lookup';
import { type DayRange, fillBuckets } from './range';
import { elementSource } from './rollups';
import {
  EXACT_EVENTS_RANGE,
  emptyFriction,
  FRICTION_IN,
  FRICTION_SUMS,
  type FrictionSumRow,
  frictionCounts,
  rangeParams,
} from './sql';

interface IssueRow {
  element_id: number;
  type: FrictionType;
  route: string;
  n: number;
  people: number;
  last_ts: string;
  sample_session: string;
  last_message: string;
  last_status: number;
  p75_duration: number;
  avg_burst: number;
}

/**
 * Issues = (element, friction type, route) groups from raw events, which stay small because
 * friction events are rare. Ranked by affected people first: 50 users hitting a problem once
 * matters more than one user rage-clicking 50 times.
 */
export async function queryFrictionIssues(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  limit: number,
): Promise<FrictionIssue[]> {
  const rows = await select<IssueRow>(
    ch,
    `SELECT element_id,
            type,
            route,
            count() AS n,
            uniq(person_hash) AS people,
            max(ts) AS last_ts,
            toString(argMax(session_id, ts)) AS sample_session,
            argMax(message, ts) AS last_message,
            argMax(status, ts) AS last_status,
            toUInt32(quantile(0.75)(duration_ms)) AS p75_duration,
            avg(count) AS avg_burst
     FROM events
     WHERE ${EXACT_EVENTS_RANGE} AND type IN (${FRICTION_IN})
     GROUP BY element_id, type, route
     ORDER BY people DESC, n DESC, last_ts DESC
     LIMIT {limit:UInt32}`,
    { ...rangeParams(projectId, range), limit },
  );
  const descriptors = await loadDescriptors(
    ch,
    projectId,
    rows.map((r) => r.element_id),
  );
  return rows.map((r) => ({
    element: describe(descriptors, r.element_id),
    type: r.type,
    route: r.route,
    count: r.n,
    people: r.people,
    lastSeen: chTimeToIso(r.last_ts),
    sampleSessionId: r.sample_session || null,
    detail: issueDetail({
      type: r.type,
      lastMessage: r.last_message,
      lastStatus: r.last_status,
      avgBurst: r.avg_burst,
      p75DurationMs: r.p75_duration,
    }),
  }));
}

export async function queryFriction(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
): Promise<FrictionResponse> {
  const params = rangeParams(projectId, range);
  const [issues, series] = await Promise.all([
    queryFrictionIssues(ch, projectId, range, 100),
    select<FrictionSumRow & { bucket: string }>(
      ch,
      `SELECT bucket, ${FRICTION_SUMS}
       FROM ${elementSource(range)} GROUP BY bucket`,
      params,
    ),
  ]);
  const counts = series.map((r) => ({ start: chTimeToIso(r.bucket), ...frictionCounts(r) }));
  const totals = emptyFriction();
  for (const row of counts) {
    for (const type of FRICTION_TYPES) totals[type] += row[type];
  }

  return {
    range: range.bounds,
    bucket: range.bucket,
    issues,
    totals,
    series: fillBuckets<{ start: string } & FrictionCounts>(range.buckets, counts, (start) => ({
      start,
      ...emptyFriction(),
    })),
  };
}
