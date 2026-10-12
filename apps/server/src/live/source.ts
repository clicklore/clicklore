import type { EventType } from '@clicklore/protocol';
import type { LiveEvent, LivePresence, LivePresenceResponse } from '@clicklore/protocol/api';
import { type ClickHouseClient, chTimeToIso, select } from '../clickhouse/client';
import type { LiveDirectory } from './directory';
import { actionPhrase, type LiveRow, toLiveEvent } from './events';

/** Where the hub gets history and descriptors from; ClickHouse in production, fakes in tests. */
export interface LiveSource {
  /** Most recent streamable events, oldest first. */
  recent(projectId: number, limit: number): Promise<LiveEvent[]>;
  /** Sessions with activity in the last `windowMs`: the `limit` most recent, and how many in total. */
  presence(projectId: number, windowMs: number, limit: number): Promise<LivePresenceResponse>;
  /** Turns freshly stored rows into stream events (impressions are dropped). */
  toLiveEvents(projectId: number, rows: LiveRow[]): Promise<LiveEvent[]>;
}

const LIVE_COLUMNS = `ts, type, session_id, anon_id, user_id, route, path, element_id, label,
  name, message, value, duration_ms, count, status, scroll_depth, props`;

interface PresenceRow {
  session_id: string;
  anon: string;
  uid: string;
  route: string;
  last_ts: string;
  n: number;
  last_type: EventType;
  last_el: number;
  last_label: string;
  total: number;
}

export function clickHouseLiveSource(ch: ClickHouseClient, directory: LiveDirectory): LiveSource {
  async function convert(projectId: number, rows: LiveRow[]): Promise<LiveEvent[]> {
    const resolved = await directory.resolve(
      projectId,
      rows.map((r) => r.element_id),
      rows.map((r) => r.user_id),
    );
    const events: LiveEvent[] = [];
    for (const r of rows) {
      const event = toLiveEvent(r, resolved.element(r.element_id), resolved.personName(r.user_id));
      if (event) events.push(event);
    }
    return events;
  }

  return {
    async recent(projectId, limit) {
      const rows = await select<LiveRow>(
        ch,
        `SELECT ${LIVE_COLUMNS}
         FROM events
         WHERE project_id = {project:UInt32}
           AND toDate(ts) >= yesterday()
           AND ts > now64(3) - INTERVAL 1 DAY
           AND type != 'impressions'
         ORDER BY ts DESC
         LIMIT {limit:UInt32}`,
        { project: projectId, limit },
      );
      return convert(projectId, rows.reverse());
    },

    async presence(projectId, windowMs, limit) {
      const rows = await select<PresenceRow>(
        ch,
        `SELECT session_id,
                any(anon_id) AS anon,
                max(user_id) AS uid,
                argMax(route, ts) AS route,
                max(ts) AS last_ts,
                count() AS n,
                argMax(type, ts) AS last_type,
                argMax(element_id, ts) AS last_el,
                argMax(label, ts) AS last_label,
                count() OVER () AS total
         FROM events
         WHERE project_id = {project:UInt32}
           AND toDate(ts) >= yesterday()
           AND ts > now64(3) - toIntervalMillisecond({window:UInt32})
           AND type != 'impressions'
         GROUP BY session_id
         ORDER BY last_ts DESC
         LIMIT {limit:UInt32}`,
        { project: projectId, window: windowMs, limit },
      );
      const resolved = await directory.resolve(
        projectId,
        rows.map((r) => r.last_el),
        rows.map((r) => r.uid),
      );
      const presence = rows.map((r): LivePresence => {
        const element = resolved.element(r.last_el);
        return {
          sessionId: r.session_id,
          personId: r.uid || r.anon,
          userId: r.uid || null,
          personName: resolved.personName(r.uid),
          route: r.route,
          lastTs: chTimeToIso(r.last_ts),
          lastAction: actionPhrase({
            type: r.last_type,
            route: r.route,
            element,
            label: r.last_label || null,
            detail: null,
          }),
          events: r.n,
        };
      });
      return { presence, total: rows[0]?.total ?? 0 };
    },

    toLiveEvents: convert,
  };
}
