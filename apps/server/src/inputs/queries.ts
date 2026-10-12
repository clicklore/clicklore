import type { InputFieldRow, InputsResponse, InputValuesResponse } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { describe, loadDescriptors } from '../queries/element-lookup';
import { pageTotal } from '../queries/paging';
import type { DayRange } from '../queries/range';
import { EVENTS_RANGE } from '../queries/sql';

/** Captured values (`field_value` events, opt-in) per field. Aliases never reuse column names. */
const VALUES = `${EVENTS_RANGE} AND type = 'field_value'`;
const MAX_FIELDS = 200;
const TOP_VALUES = 5;

interface FieldRow {
  element_id: number;
  n: number;
  n_distinct: number;
  n_people: number;
  routes: string[];
  last_ts: string;
}

export async function queryInputs(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
): Promise<InputsResponse> {
  const params = { project: projectId, from: range.from, to: range.to };
  const fields = await select<FieldRow>(
    ch,
    `SELECT element_id,
            count() AS n,
            uniqExact(value) AS n_distinct,
            uniq(person_hash) AS n_people,
            groupUniqArray(5)(route) AS routes,
            max(ts) AS last_ts
     FROM events
     WHERE ${VALUES}
     GROUP BY element_id
     ORDER BY n DESC
     LIMIT ${MAX_FIELDS}`,
    params,
  );
  if (fields.length === 0) return { rows: [] };
  const ids = fields.map((f) => f.element_id);
  const [descriptors, top] = await Promise.all([
    loadDescriptors(ch, projectId, ids),
    select<{ element_id: number; v: string; n: number }>(
      ch,
      `SELECT element_id, value AS v, count() AS n
       FROM events
       WHERE ${VALUES} AND element_id IN {ids:Array(UInt64)}
       GROUP BY element_id, v
       ORDER BY element_id, n DESC, v
       LIMIT ${TOP_VALUES} BY element_id`,
      { ...params, ids },
    ),
  ]);
  const topByField = new Map<number, Array<{ value: string; count: number }>>();
  for (const t of top) {
    const list = topByField.get(t.element_id) ?? [];
    list.push({ value: t.v, count: t.n });
    topByField.set(t.element_id, list);
  }
  return {
    rows: fields.map(
      (f): InputFieldRow => ({
        element: describe(descriptors, f.element_id),
        routes: f.routes,
        values: f.n,
        distinctValues: f.n_distinct,
        people: f.n_people,
        topValues: topByField.get(f.element_id) ?? [],
        lastSeen: chTimeToIso(f.last_ts),
      }),
    ),
  };
}

export interface ValuesParams {
  q?: string;
  limit: number;
  offset: number;
}

export async function queryInputValues(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  elementId: number,
  params: ValuesParams,
): Promise<InputValuesResponse> {
  const queryParams = {
    project: projectId,
    from: range.from,
    to: range.to,
    element: elementId,
    q: params.q,
    limit: params.limit,
    offset: params.offset,
  };
  const aggregate = `
    SELECT value AS v, count() AS n, uniq(person_hash) AS n_people, max(ts) AS last_ts
    FROM events
    WHERE ${VALUES} AND element_id = {element:UInt64}
      ${params.q === undefined ? '' : 'AND positionCaseInsensitiveUTF8(value, {q:String}) > 0'}
    GROUP BY v`;
  const [rows, descriptors] = await Promise.all([
    select<{ v: string; n: number; n_people: number; last_ts: string; total: number }>(
      ch,
      `SELECT *, count() OVER () AS total
       FROM (${aggregate})
       ORDER BY n DESC, v
       LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
      queryParams,
    ),
    loadDescriptors(ch, projectId, [elementId]),
  ]);
  return {
    element: describe(descriptors, elementId),
    values: rows.map((r) => ({
      value: r.v,
      count: r.n,
      people: r.n_people,
      lastSeen: chTimeToIso(r.last_ts),
    })),
    total: await pageTotal(ch, rows, params.offset, aggregate, queryParams),
  };
}
