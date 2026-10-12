import type { Scalar } from '@clicklore/protocol';
import type { PeopleResponse, PersonRow } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { pageTotal } from './paging';
import type { DayRange } from './range';
import { ROLLUP_RANGE } from './sql';

export interface PeopleParams {
  q?: string;
  identified?: boolean;
  /** exact person id (person detail) */
  personId?: string;
  limit: number;
  offset: number;
}

interface Row {
  person: string;
  uid: string;
  n_events: number;
  n_clicks: number;
  n_friction: number;
  n_sessions: number;
  first_ts: string;
  last_ts: string;
  total: number;
}

export async function queryPeople(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  params: PeopleParams,
): Promise<PeopleResponse> {
  const where = [ROLLUP_RANGE];
  if (params.personId !== undefined) where.push('person = {person:String}');
  if (params.q !== undefined) {
    // the person id itself, or identified people whose latest traits (email, name...) contain q
    where.push(`(positionCaseInsensitiveUTF8(person, {q:String}) > 0
      OR person IN (SELECT user_id FROM persons WHERE project_id = {project:UInt32}
                    GROUP BY user_id
                    HAVING positionCaseInsensitiveUTF8(argMax(traits, updated_at), {q:String}) > 0))`);
  }
  const having =
    params.identified === undefined ? '1' : params.identified ? "uid != ''" : "uid = ''";

  const aggregate = `
    SELECT person,
           max(user_id) AS uid,
           sum(events) AS n_events,
           sum(clicks) AS n_clicks,
           sum(friction) AS n_friction,
           uniqMerge(sessions) AS n_sessions,
           min(first_ts) AS first_ts,
           max(last_ts) AS last_ts
    FROM person_daily
    WHERE ${where.join(' AND ')}
    GROUP BY person
    HAVING ${having}`;
  const queryParams = {
    project: projectId,
    from: range.from,
    to: range.to,
    person: params.personId,
    q: params.q,
    limit: params.limit,
    offset: params.offset,
  };

  const rows = await select<Row>(
    ch,
    `SELECT *, count() OVER () AS total
     FROM (${aggregate})
     ORDER BY last_ts DESC, person
     LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
    queryParams,
  );
  const total = await pageTotal(ch, rows, params.offset, aggregate, queryParams);

  const traits = await loadTraits(
    ch,
    projectId,
    rows.filter((r) => r.uid !== '').map((r) => r.uid),
  );
  return {
    rows: rows.map((r) => toPersonRow(r, traits.get(r.uid) ?? {})),
    total,
  };
}

async function loadTraits(
  ch: ClickHouseClient,
  projectId: number,
  userIds: string[],
): Promise<Map<string, Record<string, Scalar>>> {
  const out = new Map<string, Record<string, Scalar>>();
  if (userIds.length === 0) return out;
  const rows = await select<{ user_id: string; traits: string }>(
    ch,
    `SELECT user_id, argMax(traits, updated_at) AS traits
     FROM persons
     WHERE project_id = {project:UInt32} AND user_id IN {ids:Array(String)}
     GROUP BY user_id`,
    { project: projectId, ids: userIds },
  );
  for (const r of rows) out.set(r.user_id, parseTraits(r.traits));
  return out;
}

function parseTraits(json: string): Record<string, Scalar> {
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, Scalar>)
      : {};
  } catch {
    return {};
  }
}

function toPersonRow(r: Row, traits: Record<string, Scalar>): PersonRow {
  return {
    personId: r.person,
    userId: r.uid || null,
    traits,
    firstSeen: chTimeToIso(r.first_ts),
    lastSeen: chTimeToIso(r.last_ts),
    sessions: r.n_sessions,
    events: r.n_events,
    clicks: r.n_clicks,
    friction: r.n_friction,
  };
}
