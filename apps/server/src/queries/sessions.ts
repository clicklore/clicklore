import type { EventType } from '@clicklore/protocol';
import type {
  PersonDetailResponse,
  SessionDetailResponse,
  SessionRow,
  TrailEvent,
} from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import { notFound } from '../http/errors';
import { isUuid } from '../lib/uuid';
import { eventDetail } from './detail';
import { describe, loadDescriptors } from './element-lookup';
import { queryPeople } from './people';
import type { DayRange } from './range';
import { EXACT_EVENTS_RANGE, rangeParams } from './sql';

interface SessionAgg {
  session_id: string;
  anon: string;
  uid: string;
  s_start: string;
  s_end: string;
  n_pages: number;
  n_clicks: number;
  n_friction: number;
  entry: string;
  b: string;
  o: string;
  d: string;
  c: string;
}

const SESSION_COLUMNS = `
  session_id,
  toString(any(anon_id)) AS anon,
  max(user_id) AS uid,
  min(start_ts) AS s_start,
  max(end_ts) AS s_end,
  sum(pageviews) AS n_pages,
  sum(clicks) AS n_clicks,
  sum(friction) AS n_friction,
  argMinMerge(entry_route) AS entry,
  any(browser) AS b,
  any(os) AS o,
  any(device) AS d,
  any(country) AS c`;

/**
 * Identified people are keyed by user id, anonymous ones by their anonymous id. The predicate
 * matches either form; the anonymous branch is only enabled when the id is a UUID, so a
 * non-UUID user id can never match through a zero-UUID fallback.
 */
const PERSON_MATCH =
  "(user_id = {person:String} OR ({anonOk:UInt8} = 1 AND user_id = '' AND anon_id = {anon:UUID}))";

const ZERO_UUID = '00000000-0000-0000-0000-000000000000';

export function personParams(personId: string): { person: string; anon: string; anonOk: number } {
  const anonymous = isUuid(personId);
  return {
    person: personId,
    anon: anonymous ? personId.toLowerCase() : ZERO_UUID,
    anonOk: anonymous ? 1 : 0,
  };
}

export async function queryPersonDetail(
  ch: ClickHouseClient,
  projectId: number,
  range: DayRange,
  personId: string,
): Promise<PersonDetailResponse> {
  const params = { ...rangeParams(projectId, range), ...personParams(personId) };
  const [people, top, sessions] = await Promise.all([
    queryPeople(ch, projectId, range, { personId, limit: 1, offset: 0 }),
    select<{ element_id: number; n: number }>(
      ch,
      `SELECT element_id, count() AS n
       FROM events
       WHERE ${EXACT_EVENTS_RANGE} AND type = 'click' AND ${PERSON_MATCH}
       GROUP BY element_id ORDER BY n DESC LIMIT 10`,
      params,
    ),
    // The inner lookup uses the user/anon skip indexes and skips rows that ended before the range.
    // Filtering partial rows on `end_ts` is safe because a session's end is the max over its
    // rows: one that reaches into the range has a row that does (a bound on the min `start_ts`
    // as well could drop sessions spanning the range). The outer query merges all rows.
    select<SessionAgg>(
      ch,
      `SELECT ${SESSION_COLUMNS}
       FROM sessions
       WHERE project_id = {project:UInt32}
         AND session_id IN (SELECT session_id FROM sessions
                            WHERE project_id = {project:UInt32}
                              AND (user_id = {person:String} OR ({anonOk:UInt8} = 1 AND anon_id = {anon:UUID}))
                              AND end_ts >= {start:DateTime64(3, 'UTC')})
       GROUP BY session_id
       HAVING s_start < {end:DateTime64(3, 'UTC')} AND s_end >= {start:DateTime64(3, 'UTC')}
       ORDER BY s_start DESC
       LIMIT 50`,
      params,
    ),
  ]);
  const person = people.rows[0];
  if (!person) throw notFound('No activity for this person in the selected range');
  const descriptors = await loadDescriptors(
    ch,
    projectId,
    top.map((r) => r.element_id),
  );
  return {
    range: range.bounds,
    person,
    topElements: top.map((r) => ({ element: describe(descriptors, r.element_id), clicks: r.n })),
    sessions: sessions.map(toSessionRow),
  };
}

interface TrailRow {
  ts: string;
  type: EventType;
  route: string;
  path: string;
  element_id: number;
  label: string;
  name: string;
  message: string;
  value: string;
  duration_ms: number;
  count: number;
  status: number;
  scroll_depth: number;
  props: Record<string, string>;
}

const TRAIL_LIMIT = 2000;

export async function querySession(
  ch: ClickHouseClient,
  projectId: number,
  sessionId: string,
): Promise<SessionDetailResponse> {
  const [session] = await select<SessionAgg>(
    ch,
    `SELECT ${SESSION_COLUMNS}
     FROM sessions
     WHERE project_id = {project:UInt32} AND session_id = {session:UUID}
     GROUP BY session_id`,
    { project: projectId, session: sessionId },
  );
  if (!session) throw notFound('Session not found');

  // Bounding by the session's days lets ClickHouse skip all other partitions/granules.
  const events = await select<TrailRow>(
    ch,
    `SELECT ts, type, route, path, element_id, label,
            name, message, value, duration_ms, count, status, scroll_depth, props
     FROM events
     WHERE project_id = {project:UInt32}
       AND toDate(ts) BETWEEN toDate({start:DateTime64(3, 'UTC')}) AND toDate({end:DateTime64(3, 'UTC')})
       AND session_id = {session:UUID}
       AND type != 'impressions'
     ORDER BY ts
     LIMIT {limit:UInt32}`,
    {
      project: projectId,
      session: sessionId,
      start: session.s_start,
      end: session.s_end,
      limit: TRAIL_LIMIT,
    },
  );
  const descriptors = await loadDescriptors(
    ch,
    projectId,
    events.map((e) => e.element_id),
  );
  return {
    session: {
      ...toSessionRow(session),
      personId: session.uid || session.anon,
      userId: session.uid || null,
    },
    events: events.map(
      (e): TrailEvent => ({
        ts: chTimeToIso(e.ts),
        type: e.type,
        route: e.route,
        path: e.path || null,
        element: e.element_id === 0 ? null : describe(descriptors, e.element_id),
        label: e.label || null,
        detail: eventDetail(e),
        durationMs: e.duration_ms || null,
      }),
    ),
  };
}

function toSessionRow(s: SessionAgg): SessionRow {
  const start = chTimeToIso(s.s_start);
  const end = chTimeToIso(s.s_end);
  return {
    id: s.session_id,
    start,
    end,
    durationMs: Date.parse(end) - Date.parse(start),
    pages: s.n_pages,
    clicks: s.n_clicks,
    friction: s.n_friction,
    entryRoute: s.entry,
    browser: s.b,
    os: s.o,
    device: s.d,
    country: s.c,
  };
}
