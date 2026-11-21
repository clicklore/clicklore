import type { PeopleResponse, PersonRow } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { pageTotal } from './paging';
import type { DayRange } from './range';
import { personSource } from './rollups';
import { rangeParams } from './sql';
import { loadTraits, type Traits } from './traits';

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
  const where = ['1'];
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
    FROM ${personSource(range, where.join(' AND '))}
    GROUP BY person
    HAVING ${having}`;
  const queryParams = {
    ...rangeParams(projectId, range),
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
    rows.map((r) => r.uid),
  );
  return {
    range: range.bounds,
    rows: rows.map((r) => toPersonRow(r, traits.get(r.uid) ?? {})),
    total,
  };
}

function toPersonRow(r: Row, traits: Traits): PersonRow {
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
