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

/**
 * Which time span each part of the Overview covers. With `range=24h` they differ: the KPIs cover
 * exactly the last 24 hours, the chart and the top lists the two UTC days that window touches.
 */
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

  const { prevStart, start, end } = range.window;
  return {
    range: { from: range.from, to: range.to },
    windows: {
      kpis: {
        previousStart: new Date(prevStart).toISOString(),
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
      },
      lists: { from: range.from, to: range.to },
    },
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

const HOUR_MS = 3_600_000;
const floorHour = (ms: number) => ms - (ms % HOUR_MS);
const ceilHour = (ms: number) => floorHour(ms + HOUR_MS - 1);

/**
 * KPIs over exact windows: current [start, end) vs previous [prevStart, start). Daily rollups
 * cannot express partial days, which made deltas compare a partial today against full days.
 *
 * Whole hours come from `project_hourly`. When the window edges are not on the hour (the presets
 * end "now"), the partial hours at the three edges (prevStart, start, end) are read from raw
 * events and merged into the same uniq states, so people and sessions stay distinct counts
 * across both sources. At most three hours of raw events are scanned, whatever the range.
 */
async function queryKpis(
  ch: ClickHouseClient,
  projectId: number,
  window: TimeWindow,
): Promise<OverviewResponse['kpis']> {
  const [row] = await select<KpiRow>(
    ch,
    `SELECT
       uniqMergeIf(people, cur) AS c_people,
       uniqMergeIf(people, NOT cur) AS p_people,
       uniqMergeIf(sessions, cur) AS c_sessions,
       uniqMergeIf(sessions, NOT cur) AS p_sessions,
       sumIf(clicks, cur) AS c_clicks,
       sumIf(clicks, NOT cur) AS p_clicks,
       sumIf(friction, cur) AS c_friction,
       sumIf(friction, NOT cur) AS p_friction
     FROM (
       SELECT hour >= {start:DateTime64(3, 'UTC')} AS cur,
              people, sessions, toUInt64(clicks) AS clicks, toUInt64(friction) AS friction
       FROM project_hourly
       WHERE project_id = {project:UInt32}
         AND hour >= {prevWhole:DateTime64(3, 'UTC')} AND hour < {endWhole:DateTime64(3, 'UTC')}
         AND NOT (hour >= {splitFrom:DateTime64(3, 'UTC')} AND hour < {splitTo:DateTime64(3, 'UTC')})
       UNION ALL
       SELECT ts >= {start:DateTime64(3, 'UTC')} AS cur,
              uniqStateIf(person_hash, type != 'impressions') AS people,
              uniqStateIf(session_id, type != 'impressions') AS sessions,
              countIf(type = 'click') AS clicks,
              countIf(type IN (${FRICTION_IN})) AS friction
       FROM events
       WHERE project_id = {project:UInt32}
         AND ((ts >= {prevStart:DateTime64(3, 'UTC')} AND ts < {prevWhole:DateTime64(3, 'UTC')})
           OR (ts >= {splitFrom:DateTime64(3, 'UTC')} AND ts < {splitTo:DateTime64(3, 'UTC')})
           OR (ts >= {endWhole:DateTime64(3, 'UTC')} AND ts < {end:DateTime64(3, 'UTC')}))
       GROUP BY cur
     )`,
    {
      project: projectId,
      prevStart: msToChTime(window.prevStart),
      prevWhole: msToChTime(ceilHour(window.prevStart)),
      start: msToChTime(window.start),
      // the hour the windows meet in, split between them at `start`
      splitFrom: msToChTime(floorHour(window.start)),
      splitTo: msToChTime(ceilHour(window.start)),
      endWhole: msToChTime(floorHour(window.end)),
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
