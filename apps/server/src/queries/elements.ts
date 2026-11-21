import { ELEMENT_KINDS, type ElementKind } from '@clicklore/protocol';
import type {
  ElementFilter,
  ElementInsight,
  ElementRow,
  ElementSort,
  RangedElementsResponse,
} from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { badRequest } from '../http/errors';
import { describe, loadDescriptors } from './element-lookup';
import { pageTotal } from './paging';
import { boundedInt, optionalText } from './params';
import type { DayRange } from './range';
import { elementSource } from './rollups';
import {
  ELEMENT_AUDIENCE,
  FRICTION_SUMS,
  FRICTION_TOTAL,
  type FrictionSumRow,
  frictionCounts,
  rangeParams,
  UNUSED_ELEMENT,
} from './sql';

export interface ElementsParams {
  filter: ElementFilter;
  sort: ElementSort;
  route?: string;
  area?: string;
  /** Project-scoped element ids resolved from the exact area by the route. */
  areaIds?: number[];
  kind?: ElementKind;
  q?: string;
  limit: number;
  offset: number;
  /** restrict to one element (element detail) */
  elementId?: number;
}

const FILTERS: Record<ElementFilter, string> = {
  all: '1',
  unused: UNUSED_ELEMENT,
  friction: 'friction_total > 0',
};

const SORTS: Record<ElementSort, string> = {
  clicks: 'n_clicks DESC, n_people DESC',
  people: 'n_people DESC, n_clicks DESC',
  usage: 'usage_rate DESC, n_audience DESC',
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
    area: optionalText(query.area, 100),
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
  n_audience: number;
  usage_rate: number | null;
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
): Promise<RangedElementsResponse> {
  const interval = { range: range.bounds, bucket: range.bucket, buckets: range.buckets };
  if (params.areaIds?.length === 0) return { ...interval, rows: [], total: 0 };

  const conditions = ['1'];
  if (params.areaIds !== undefined) conditions.push('element_id IN {areaIds:Array(UInt64)}');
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
      ${ELEMENT_AUDIENCE} AS n_audience,
      n_people / nullIf(n_audience, 0) AS usage_rate,
      ${FRICTION_SUMS},
      ${FRICTION_TOTAL} AS friction_total,
      uniqMerge(friction_people) AS n_friction_people,
      min(first_ts) AS first_ts,
      max(last_ts) AS last_ts
    FROM ${elementSource(range, conditions.join(' AND '))}
    GROUP BY element_id
    HAVING ${FILTERS[params.filter]}`;
  const queryParams = {
    ...rangeParams(projectId, range),
    areaIds: params.areaIds,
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
    loadSparks(ch, projectId, range, ids, params.route),
  ]);

  return {
    ...interval,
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
  route: string | undefined,
): Promise<Map<number, Map<string, number>>> {
  const out = new Map<number, Map<string, number>>();
  if (ids.length === 0) return out;
  const where = `element_id IN {ids:Array(UInt64)}${route === undefined ? '' : ' AND route = {route:String}'}`;
  const rows = await select<{ element_id: number; bucket: string; n: number }>(
    ch,
    `SELECT element_id, bucket, sum(clicks) AS n
     FROM ${elementSource(range, where)}
     GROUP BY element_id, bucket`,
    { ...rangeParams(projectId, range), ids, route },
  );
  for (const r of rows) {
    const byBucket = out.get(r.element_id) ?? new Map<string, number>();
    byBucket.set(chTimeToIso(r.bucket), r.n);
    out.set(r.element_id, byBucket);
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
    audience: r.n_audience,
    usageRate: r.usage_rate,
    friction: frictionCounts(r),
    frictionTotal: r.friction_total,
    frictionPeople: r.n_friction_people,
    spark: range.buckets.map(({ start }) => spark?.get(start) ?? 0),
    firstSeen: chTimeToIso(r.first_ts),
    lastSeen: chTimeToIso(r.last_ts),
  };
}

/** Overview area totals include every classified element active in the interval. */
export async function queryFeatureAreas(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  insights: ElementInsight[],
): Promise<Array<{ area: string; clicks: number; elements: number; unused: number }>> {
  if (insights.length === 0) return [];
  return select(
    ch,
    `SELECT transform(element_id, {areaIds:Array(UInt64)}, {areas:Array(String)}, '') AS area,
            sum(n_clicks) AS clicks, count() AS elements, countIf(${UNUSED_ELEMENT}) AS unused
     FROM (
       SELECT element_id, sum(clicks) AS n_clicks, uniqMerge(clickers) AS n_people,
              ${ELEMENT_AUDIENCE} AS n_audience, n_people / nullIf(n_audience, 0) AS usage_rate
       FROM ${elementSource(range, 'element_id IN {areaIds:Array(UInt64)}')}
       GROUP BY element_id
     )
     GROUP BY area
     ORDER BY clicks DESC, area
     LIMIT 5`,
    {
      ...rangeParams(projectId, range),
      areaIds: insights.map((i) => Number.parseInt(i.elementId, 36)),
      areas: insights.map((i) => i.area),
    },
  );
}
