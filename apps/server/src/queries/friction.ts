import type { FrictionType } from '@clicklore/protocol';
import type { FrictionCounts, FrictionIssue, FrictionResponse } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { issueDetail } from './detail';
import { describe, loadDescriptors } from './element-lookup';
import { type DayRange, fillDays } from './range';
import {
  EVENTS_RANGE,
  emptyFriction,
  FRICTION_IN,
  FRICTION_SUMS,
  type FrictionSumRow,
  frictionCounts,
  ROLLUP_RANGE,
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
     WHERE ${EVENTS_RANGE} AND type IN (${FRICTION_IN})
     GROUP BY element_id, type, route
     ORDER BY people DESC, n DESC, last_ts DESC
     LIMIT {limit:UInt32}`,
    { project: projectId, from: range.from, to: range.to, limit },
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
  const params = { project: projectId, from: range.from, to: range.to };
  const [issues, totals, series] = await Promise.all([
    queryFrictionIssues(ch, projectId, range, 100),
    select<FrictionSumRow>(
      ch,
      `SELECT ${FRICTION_SUMS} FROM element_daily WHERE ${ROLLUP_RANGE}`,
      params,
    ),
    select<FrictionSumRow & { day: string }>(
      ch,
      `SELECT day, ${FRICTION_SUMS}
       FROM element_daily WHERE ${ROLLUP_RANGE} GROUP BY day ORDER BY day`,
      params,
    ),
  ]);
  const daily = series.map((r) => ({ day: r.day, ...frictionCounts(r) }));
  return {
    issues,
    totals: totals[0] ? frictionCounts(totals[0]) : emptyFriction(),
    series: fillDays<{ day: string } & FrictionCounts>(range.days, daily, (day) => ({
      day,
      ...emptyFriction(),
    })),
  };
}
