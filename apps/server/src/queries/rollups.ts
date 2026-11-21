import { FRICTION_TYPES } from '@clicklore/protocol';
import { ceilBucket, DAY_MS, type DayRange, floorBucket } from './range';
import { bucketSql, EXACT_EVENTS_RANGE, FRICTION_IN, ROLLUP_RANGE } from './sql';

interface Rollup {
  table: string;
  keys: string;
  /** Raw expressions for SimpleAggregateFunction(sum, UInt64) columns. */
  counts: Record<string, string>;
  /** Raw expressions for states and other values. */
  columns: Record<string, { raw: string; daily?: string }>;
  events: string;
  eventFilter?: string;
}

/**
 * Use daily states for every complete UTC day. Recreate matching states only
 * for partial days, or the 24h window when the requested buckets are hourly.
 */
function source(range: DayRange, rollup: Rollup, where: string): string {
  const hourly = range.bucket === 'hour';
  const { start, end } = range.window;
  const hasDays = !hourly && ceilBucket(start, DAY_MS) < floorBucket(end, DAY_MS);
  const dailyColumns = [
    ...Object.keys(rollup.counts).map((name) => `toUInt64(${name}) AS ${name}`),
    ...Object.entries(rollup.columns).map(([name, { daily }]) => daily ?? name),
  ];
  const days = `SELECT ${rollup.keys}, ${bucketSql('day', 'day')} AS bucket,
      ${dailyColumns.join(', ')}
    FROM ${rollup.table}
    WHERE ${ROLLUP_RANGE} AND ${where}`;
  if (hasDays && start % DAY_MS === 0 && end % DAY_MS === 0) return `(${days})`;

  const edge = hasDays ? 'AND (toDate(ts) < {wholeFrom:Date} OR toDate(ts) >= {wholeTo:Date})' : '';
  const predicate = `${EXACT_EVENTS_RANGE} ${edge}`;
  const eventFilter = rollup.eventFilter ? ` AND ${rollup.eventFilter}` : '';
  const events = `(SELECT ${rollup.events} FROM events WHERE ${predicate}${eventFilter})`;
  const rawColumns = [
    ...Object.entries(rollup.counts),
    ...Object.entries(rollup.columns).map(([name, { raw }]) => [name, raw]),
  ].map(([name, expr]) => `${expr} AS ${name}`);
  const raw = `SELECT ${rollup.keys}, ${bucketSql(range.bucket, 'ts')} AS bucket, ${rawColumns.join(', ')}
    FROM ${events}
    WHERE ${where}
    GROUP BY ${rollup.keys}, bucket`;
  return `(${hasDays ? `${days} UNION ALL ` : ''}${raw})`;
}

const FRICTION_COLUMNS = Object.fromEntries(
  FRICTION_TYPES.map((type) => [type, `countIf(type = '${type}')`]),
);

// Normalize SimpleAggregateFunction values before UNION ALL with freshly computed states.
const TIMESTAMPS = {
  first_ts: { raw: 'min(ts)', daily: "toDateTime64(first_ts, 3, 'UTC') AS first_ts" },
  last_ts: { raw: 'max(ts)', daily: "toDateTime64(last_ts, 3, 'UTC') AS last_ts" },
};

const ELEMENT: Rollup = {
  table: 'element_daily',
  keys: 'element_id, route',
  counts: {
    clicks: "countIf(type = 'click')",
    impressions: "countIf(type = 'impressions')",
    ...FRICTION_COLUMNS,
  },
  columns: {
    clickers: { raw: "uniqStateIf(person_hash, type = 'click')" },
    viewers: { raw: "uniqStateIf(person_hash, type = 'impressions')" },
    friction_people: { raw: `uniqStateIf(person_hash, type IN (${FRICTION_IN}))` },
    ...TIMESTAMPS,
  },
  // Name the original scalar key separately so the expanded key can be
  // shared by click and impression events, just as in the two materialized views.
  events: `ts, route, type, person_hash,
    arrayJoin(if(type = 'impressions', elements, if(events.element_id = 0, [], [events.element_id]))) AS element_id`,
};

const PAGE: Rollup = {
  table: 'page_daily',
  keys: 'route',
  counts: {
    views: "countIf(type = 'pageview')",
    leaves: "countIf(type = 'page_leave')",
    duration_ms: "sumIf(toUInt64(raw_duration), type = 'page_leave')",
    scroll_sum: "sumIf(toUInt64(scroll_depth), type = 'page_leave')",
    quick_backs: "countIf(type = 'quick_back')",
    errors: "countIf(type = 'error')",
    friction: `countIf(type IN (${FRICTION_IN}))`,
  },
  columns: { visitors: { raw: "uniqStateIf(person_hash, type = 'pageview')" } },
  events: 'ts, route, type, person_hash, duration_ms AS raw_duration, scroll_depth',
  eventFilter: "type != 'impressions'",
};

const PERSON: Rollup = {
  table: 'person_daily',
  keys: 'person',
  counts: {
    events: 'count()',
    clicks: "countIf(type = 'click')",
    friction: `countIf(type IN (${FRICTION_IN}))`,
  },
  columns: {
    user_id: { raw: 'max(raw_user)', daily: 'toString(user_id) AS user_id' },
    sessions: { raw: 'uniqState(session_id)' },
    ...TIMESTAMPS,
  },
  events: 'ts, person, user_id AS raw_user, type, session_id',
};

export function elementSource(range: DayRange, where = '1'): string {
  return source(range, ELEMENT, where);
}

export function pageSource(range: DayRange): string {
  return source(range, PAGE, '1');
}

export function personSource(range: DayRange, where: string): string {
  return source(range, PERSON, where);
}
