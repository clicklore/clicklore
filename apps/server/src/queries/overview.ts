import type { Kpi, OverviewResponse } from '@clicklore/protocol/api';
import { type ClickHouseClient, msToChTime, select } from '../clickhouse/client';
import { queryElements } from './elements';
import { queryFrictionIssues } from './friction';
import { queryPages } from './pages';
import { type DayRange, fillDays, type TimeWindow } from './range';
import { FRICTION_IN } from './sql';

interface Totals {
  people: number;
  sessions: number;
  clicks: number;
  friction: number;
}

interface KpiRow {
  c_people: number;
  p_people: number;
  c_sessions: number;
  p_sessions: number;
  c_clicks: number;
  p_clicks: number;
  c_friction: number;
  p_friction: number;
}

interface SeriesRow {
  day: string;
  n_people: number;
  n_sessions: number;
  n_clicks: number;
  n_friction: number;
}

export async function queryOverview(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
): Promise<OverviewResponse> {
  const [kpis, series, elements, friction, pages] = await Promise.all([
    queryKpis(ch, projectId, range.window),
    select<SeriesRow>(
      ch,
      `SELECT day,
              uniqMerge(people) AS n_people, uniqMerge(sessions) AS n_sessions,
              sum(clicks) AS n_clicks, sum(friction) AS n_friction
       FROM project_daily
       WHERE project_id = {project:UInt32} AND day BETWEEN {from:Date} AND {to:Date}
       GROUP BY day ORDER BY day`,
      { project: projectId, from: range.from, to: range.to },
    ),
    queryElements(ch, projectId, range, { filter: 'all', sort: 'clicks', limit: 5, offset: 0 }),
    queryFrictionIssues(ch, projectId, range, 5),
    queryPages(ch, projectId, range, 5),
  ]);

  return {
    range: { from: range.from, to: range.to },
    kpis,
    series: fillDays(
      range.days,
      series.map((r) => ({
        day: r.day,
        people: r.n_people,
        sessions: r.n_sessions,
        clicks: r.n_clicks,
        friction: r.n_friction,
      })),
      (day) => ({ day, people: 0, sessions: 0, clicks: 0, friction: 0 }),
    ),
    topElements: elements.rows,
    topFriction: friction,
    topPages: pages.rows,
  };
}

/**
 * KPIs over exact windows from raw events: current [start, end) vs previous [prevStart, start).
 * Daily rollups cannot express partial days, which made deltas compare a partial today against
 * full days.
 */
async function queryKpis(
  ch: ClickHouseClient,
  projectId: number,
  window: TimeWindow,
): Promise<OverviewResponse['kpis']> {
  const [row] = await select<KpiRow>(
    ch,
    `SELECT
       uniqIf(person_hash, ts >= {start:DateTime64(3, 'UTC')}) AS c_people,
       uniqIf(person_hash, ts < {start:DateTime64(3, 'UTC')}) AS p_people,
       uniqIf(session_id, ts >= {start:DateTime64(3, 'UTC')}) AS c_sessions,
       uniqIf(session_id, ts < {start:DateTime64(3, 'UTC')}) AS p_sessions,
       countIf(type = 'click' AND ts >= {start:DateTime64(3, 'UTC')}) AS c_clicks,
       countIf(type = 'click' AND ts < {start:DateTime64(3, 'UTC')}) AS p_clicks,
       countIf(type IN (${FRICTION_IN}) AND ts >= {start:DateTime64(3, 'UTC')}) AS c_friction,
       countIf(type IN (${FRICTION_IN}) AND ts < {start:DateTime64(3, 'UTC')}) AS p_friction
     FROM events
     WHERE project_id = {project:UInt32}
       AND toDate(ts) BETWEEN toDate({prevStart:DateTime64(3, 'UTC')}) AND toDate({end:DateTime64(3, 'UTC')})
       AND ts >= {prevStart:DateTime64(3, 'UTC')} AND ts < {end:DateTime64(3, 'UTC')}
       AND type != 'impressions'`,
    {
      project: projectId,
      prevStart: msToChTime(window.prevStart),
      start: msToChTime(window.start),
      end: msToChTime(window.end),
    },
  );
  const current: Totals = {
    people: row?.c_people ?? 0,
    sessions: row?.c_sessions ?? 0,
    clicks: row?.c_clicks ?? 0,
    friction: row?.c_friction ?? 0,
  };
  const previous: Totals = {
    people: row?.p_people ?? 0,
    sessions: row?.p_sessions ?? 0,
    clicks: row?.p_clicks ?? 0,
    friction: row?.p_friction ?? 0,
  };
  const kpi = (key: keyof Totals): Kpi => ({ value: current[key], previous: previous[key] });
  return {
    people: kpi('people'),
    sessions: kpi('sessions'),
    clicks: kpi('clicks'),
    friction: kpi('friction'),
  };
}
