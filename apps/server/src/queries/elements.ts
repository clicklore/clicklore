import { ELEMENT_KINDS, type ElementKind } from '@clicklore/protocol';
import type {
  ElementFilter,
  ElementRow,
  ElementSort,
  ElementsResponse,
} from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { badRequest } from '../http/errors';
import { describe, loadDescriptors } from './element-lookup';
import { pageTotal } from './paging';
import { boundedInt, optionalText } from './params';
import type { DayRange } from './range';
import { FRICTION_SUMS, type FrictionSumRow, frictionCounts, ROLLUP_RANGE } from './sql';

export interface ElementsParams {
  filter: ElementFilter;
  sort: ElementSort;
  route?: string;
  kind?: ElementKind;
  q?: string;
  limit: number;
  offset: number;
  /** restrict to one element (element detail) */
  elementId?: number;
}

/** An element counts as "unused" when people see it but (almost) nobody clicks it. */
const UNUSED_USAGE_RATE = 0.05;

const FILTERS: Record<ElementFilter, string> = {
  all: '1',
  unused: `n_viewers > 0 AND (n_clicks = 0 OR n_people / n_viewers < ${UNUSED_USAGE_RATE})`,
  friction: 'friction_total > 0',
};

const SORTS: Record<ElementSort, string> = {
  clicks: 'n_clicks DESC, n_people DESC',
  people: 'n_people DESC, n_clicks DESC',
  usage: 'usage_rate DESC, n_viewers DESC',
  friction: 'n_friction_people DESC, friction_total DESC',
  impressions: 'n_impressions DESC, n_viewers DESC',
};

const DEFAULT_SORT: Record<ElementFilter, ElementSort> = {
  all: 'clicks',
  unused: 'impressions',
  friction: 'friction',
};

const ELEMENT_FILTERS: ReadonlySet<string> = new Set(['all', 'unused', 'friction']);
const ELEMENT_SORTS: ReadonlySet<string> = new Set(Object.keys(SORTS));
const KINDS: ReadonlySet<string> = new Set(ELEMENT_KINDS);

export function parseElementsParams(query: Record<string, unknown>): ElementsParams {
  const filter = (query.filter ?? 'all') as ElementFilter;
  if (!ELEMENT_FILTERS.has(filter)) throw badRequest('`filter` must be all, unused or friction');
  const sort = (query.sort ?? DEFAULT_SORT[filter]) as ElementSort;
  if (!ELEMENT_SORTS.has(sort))
    throw badRequest(`\`sort\` must be one of ${[...ELEMENT_SORTS].join(', ')}`);
  const kind = query.kind;
  if (kind !== undefined && (typeof kind !== 'string' || !KINDS.has(kind)))
    throw badRequest('Unknown `kind`');
  return {
    filter,
    sort,
    route: optionalText(query.route, 300),
    kind: kind as ElementKind | undefined,
    q: optionalText(query.q, 100),
    limit: boundedInt(query.limit, 50, 1, 200),
    offset: boundedInt(query.offset, 0, 0, 100_000),
  };
}

interface AggRow extends FrictionSumRow {
  element_id: number;
  routes: string[];
  n_clicks: number;
  n_people: number;
  n_impressions: number;
  n_viewers: number;
  friction_total: number;
  n_friction_people: number;
  first_ts: string;
  last_ts: string;
  total: number;
}

export async function queryElements(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  params: ElementsParams,
): Promise<ElementsResponse> {
  const conditions = [ROLLUP_RANGE];
  if (params.route !== undefined) conditions.push('route = {route:String}');
  if (params.elementId !== undefined) conditions.push('element_id = {el:UInt64}');
  if (params.kind !== undefined || params.q !== undefined) {
    // match on the latest descriptor of each element (`elements` is a ReplacingMergeTree)
    const having: string[] = [];
    if (params.kind !== undefined) having.push('argMax(kind, updated_at) = {kind:String}');
    if (params.q !== undefined) {
      having.push(
        `(${['label', 'track', 'component', 'source']
          .map((col) => `positionCaseInsensitiveUTF8(argMax(${col}, updated_at), {q:String}) > 0`)
          .join(' OR ')})`,
      );
    }
    conditions.push(`element_id IN (
      SELECT element_id FROM elements WHERE project_id = {project:UInt32}
      GROUP BY element_id HAVING ${having.join(' AND ')})`);
  }

  const aggregate = `
    SELECT
      element_id,
      groupUniqArray(10)(toString(route)) AS routes,
      sum(clicks) AS n_clicks,
      uniqMerge(clickers) AS n_people,
      sum(impressions) AS n_impressions,
      uniqMerge(viewers) AS n_viewers,
      if(n_viewers = 0, 0, least(n_people / n_viewers, 1)) AS usage_rate,
      ${FRICTION_SUMS},
      f_rage_click + f_dead_click + f_error_click + f_failed_action + f_slow_interaction + f_field_error
        AS friction_total,
      uniqMerge(friction_people) AS n_friction_people,
      min(first_ts) AS first_ts,
      max(last_ts) AS last_ts
    FROM element_daily
    WHERE ${conditions.join(' AND ')}
    GROUP BY element_id
    HAVING ${FILTERS[params.filter]}`;
  const queryParams = {
    project: projectId,
    from: range.from,
    to: range.to,
    route: params.route,
    el: params.elementId,
    kind: params.kind,
    q: params.q,
    limit: params.limit,
    offset: params.offset,
  };

  const rows = await select<AggRow>(
    ch,
    `SELECT *, count() OVER () AS total
     FROM (${aggregate})
     ORDER BY ${SORTS[params.sort]}, element_id
     LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
    queryParams,
  );
  const total = await pageTotal(ch, rows, params.offset, aggregate, queryParams);

  const ids = rows.map((r) => r.element_id);
  const [descriptors, sparks] = await Promise.all([
    loadDescriptors(ch, projectId, ids),
    loadSparks(ch, projectId, range, ids),
  ]);

  return {
    rows: rows.map((r) =>
      toElementRow(r, describe(descriptors, r.element_id), sparks.get(r.element_id), range),
    ),
    total,
  };
}

async function loadSparks(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  ids: number[],
): Promise<Map<number, Map<string, number>>> {
  const out = new Map<number, Map<string, number>>();
  if (ids.length === 0) return out;
  const rows = await select<{ element_id: number; day: string; n: number }>(
    ch,
    `SELECT element_id, day, sum(clicks) AS n
     FROM element_daily
     WHERE ${ROLLUP_RANGE} AND element_id IN {ids:Array(UInt64)}
     GROUP BY element_id, day`,
    { project: projectId, from: range.from, to: range.to, ids },
  );
  for (const r of rows) {
    let byDay = out.get(r.element_id);
    if (!byDay) {
      byDay = new Map();
      out.set(r.element_id, byDay);
    }
    byDay.set(r.day, r.n);
  }
  return out;
}

function toElementRow(
  r: AggRow,
  descriptor: ReturnType<typeof describe>,
  spark: Map<string, number> | undefined,
  range: DayRange,
): ElementRow {
  return {
    ...descriptor,
    routes: r.routes.filter((route) => route !== '').sort(),
    clicks: r.n_clicks,
    people: r.n_people,
    impressions: r.n_impressions,
    viewers: r.n_viewers,
    usageRate: r.n_viewers === 0 ? null : Math.min(r.n_people / r.n_viewers, 1),
    friction: frictionCounts(r),
    frictionTotal: r.friction_total,
    frictionPeople: r.n_friction_people,
    spark: range.days.map((day) => spark?.get(day) ?? 0),
    firstSeen: chTimeToIso(r.first_ts),
    lastSeen: chTimeToIso(r.last_ts),
  };
}
