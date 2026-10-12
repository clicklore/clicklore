import type { FrictionType } from '@clicklore/protocol';
import type { ElementDetailResponse } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { notFound } from '../http/errors';
import { eventDetail } from './detail';
import { queryElements } from './elements';
import { type DayRange, fillDays } from './range';
import { EVENTS_RANGE, FRICTION_IN, FRICTION_SUM_TOTAL, ROLLUP_RANGE } from './sql';

export async function queryElementDetail(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  elementId: number,
): Promise<ElementDetailResponse> {
  const params = { project: projectId, from: range.from, to: range.to, el: elementId };
  const [summary, series, byRoute, labels, topPeople, recentFriction] = await Promise.all([
    queryElements(ch, projectId, range, {
      filter: 'all',
      sort: 'clicks',
      limit: 1,
      offset: 0,
      elementId,
    }),
    select<{
      day: string;
      n_clicks: number;
      n_people: number;
      n_impressions: number;
      n_friction: number;
    }>(
      ch,
      `SELECT day,
              sum(clicks) AS n_clicks,
              uniqMerge(clickers) AS n_people,
              sum(impressions) AS n_impressions,
              ${FRICTION_SUM_TOTAL} AS n_friction
       FROM element_daily
       WHERE ${ROLLUP_RANGE} AND element_id = {el:UInt64}
       GROUP BY day ORDER BY day`,
      params,
    ),
    select<{ route: string; n_clicks: number; n_people: number; n_impressions: number }>(
      ch,
      `SELECT route,
              sum(clicks) AS n_clicks,
              uniqMerge(clickers) AS n_people,
              sum(impressions) AS n_impressions
       FROM element_daily
       WHERE ${ROLLUP_RANGE} AND element_id = {el:UInt64}
       GROUP BY route ORDER BY n_clicks DESC, n_impressions DESC`,
      params,
    ),
    select<{ label: string; n: number }>(
      ch,
      `SELECT label, count() AS n
       FROM events
       WHERE ${EVENTS_RANGE} AND type = 'click' AND element_id = {el:UInt64}
       GROUP BY label ORDER BY n DESC LIMIT 20`,
      params,
    ),
    select<{ person: string; uid: string; n: number; last_ts: string }>(
      ch,
      `SELECT person, max(user_id) AS uid, count() AS n, max(ts) AS last_ts
       FROM events
       WHERE ${EVENTS_RANGE} AND type = 'click' AND element_id = {el:UInt64}
       GROUP BY person ORDER BY n DESC, last_ts DESC LIMIT 10`,
      params,
    ),
    select<{
      type: FrictionType;
      ts: string;
      person: string;
      session_id: string;
      message: string;
      status: number;
      duration_ms: number;
      count: number;
    }>(
      ch,
      `SELECT type, ts, person, session_id,
              message, status, duration_ms, count
       FROM events
       WHERE ${EVENTS_RANGE} AND type IN (${FRICTION_IN}) AND element_id = {el:UInt64}
       ORDER BY ts DESC LIMIT 20`,
      params,
    ),
  ]);

  const element = summary.rows[0];
  if (!element) throw notFound('No activity for this element in the selected range');
  const defaultLabel = element.label ?? '(no label)';

  return {
    element,
    series: fillDays(
      range.days,
      series.map((r) => ({
        day: r.day,
        clicks: r.n_clicks,
        people: r.n_people,
        impressions: r.n_impressions,
        friction: r.n_friction,
      })),
      (day) => ({ day, clicks: 0, people: 0, impressions: 0, friction: 0 }),
    ),
    byRoute: byRoute
      .filter((r) => r.route !== '')
      .map((r) => ({
        route: r.route,
        clicks: r.n_clicks,
        people: r.n_people,
        impressions: r.n_impressions,
      })),
    labels: mergeLabels(labels, defaultLabel),
    topPeople: topPeople.map((r) => ({
      personId: r.person,
      userId: r.uid || null,
      clicks: r.n,
      lastSeen: chTimeToIso(r.last_ts),
    })),
    recentFriction: recentFriction.map((r) => ({
      type: r.type,
      ts: chTimeToIso(r.ts),
      personId: r.person,
      sessionId: r.session_id,
      detail: eventDetail(r),
    })),
  };
}

/** Clicks without a label variant carry the element's own label. */
function mergeLabels(rows: Array<{ label: string; n: number }>, defaultLabel: string) {
  const merged = new Map<string, number>();
  for (const r of rows) {
    const label = r.label || defaultLabel;
    merged.set(label, (merged.get(label) ?? 0) + r.n);
  }
  return [...merged]
    .map(([label, clicks]) => ({ label, clicks }))
    .sort((a, b) => b.clicks - a.clicks);
}
