import { EVENT_TYPE_BY_CODE, type EventType, parseElementId } from '@clicklore/protocol';
import { chTimeToIso, select } from '../../clickhouse/client';
import { personParams } from '../../queries/sessions';
import { FRICTION_IN } from '../../queries/sql';
import { compactElements, cut, personNames } from './resolve';
import { defineTool, type ToolContext, ToolInputError } from './types';
import {
  resolveWindow,
  WINDOW_PROPERTIES,
  WINDOW_SQL,
  type WindowArgs,
  windowParams,
} from './window';

export const EVENT_TYPES = [...new Set(Object.values(EVENT_TYPE_BY_CODE))] as EventType[];

/** Metric -> aggregate expression. Static SQL only; values travel as bound params. */
export const METRICS = {
  events: "countIf(type != 'impressions')",
  clicks: "countIf(type = 'click')",
  people: 'uniq(person_hash)',
  sessions: 'uniq(session_id)',
  friction: `countIf(type IN (${FRICTION_IN}))`,
  pageviews: "countIf(type = 'pageview')",
  errors: "countIf(type IN ('error', 'error_click'))",
} as const;
export type Metric = keyof typeof METRICS;
export const METRIC_NAMES = Object.keys(METRICS) as Metric[];

const GROUPS = {
  none: null,
  person: { expr: 'person', order: 'n DESC, g' },
  element: { expr: 'element_id', order: 'n DESC, g' },
  route: { expr: 'route', order: 'n DESC, g' },
  type: { expr: 'toString(type)', order: 'n DESC, g' },
  hour: { expr: 'toStartOfHour(ts)', order: 'g' },
  day: { expr: 'toDate(ts)', order: 'g' },
} as const;
type GroupBy = keyof typeof GROUPS;

export interface EventFilters {
  route?: string;
  eventTypes?: EventType[];
  elementId?: string;
  personId?: string;
}

interface Args extends WindowArgs, EventFilters {
  metric: Metric;
  groupBy: GroupBy;
  limit?: number;
}

// Aliases avoid column names (`events` has a `value` column), so aggregates never self-reference.
interface GroupRow {
  g: string | number;
  n: number;
  n_people: number;
  uid: string;
  last_ts: string;
}

const METRIC_LABEL: Record<Metric, string> = {
  events: 'Events',
  clicks: 'Clicks',
  people: 'People',
  sessions: 'Sessions',
  friction: 'Friction events',
  pageviews: 'Page views',
  errors: 'Errors',
};

const TYPE_LABEL: Partial<Record<EventType, string>> = {
  rage_click: 'Rage clicks',
  dead_click: 'Dead clicks',
  error_click: 'Errors after click',
  failed_action: 'Failed requests',
  slow_interaction: 'Slow responses',
  field_error: 'Field errors',
  field_value: 'Entered values',
  quick_back: 'Quick backs',
  click: 'Clicks',
  pageview: 'Page views',
};

/** WHERE fragments + params for the shared filters (route, types, element, person). */
export function filterSql(filters: EventFilters): {
  where: string[];
  params: Record<string, unknown>;
} {
  const where: string[] = [];
  const params: Record<string, unknown> = {};
  if (filters.route !== undefined) {
    where.push('route = {route:String}');
    params.route = filters.route;
  }
  if (filters.eventTypes && filters.eventTypes.length > 0) {
    where.push('toString(type) IN {types:Array(String)}');
    params.types = filters.eventTypes;
  } else {
    // impressions are bookkeeping (what was seen), not activity
    where.push("type != 'impressions'");
  }
  if (filters.elementId !== undefined) {
    const id = parseElementId(filters.elementId);
    if (id === null) throw new ToolInputError(`Unknown element id "${filters.elementId}"`);
    where.push('element_id = {element:UInt64}');
    params.element = id;
  }
  if (filters.personId !== undefined) {
    where.push(
      "(user_id = {person:String} OR ({anonOk:UInt8} = 1 AND user_id = '' AND anon_id = {anon:UUID}))",
    );
    Object.assign(params, personParams(filters.personId));
  }
  return { where, params };
}

export const queryEvents = defineTool<Args>({
  name: 'query_events',
  description:
    'Count behaviour events for the project over an exact time window, optionally grouped. ' +
    'Use for "most active users" (metric=events, groupBy=person), "most clicked buttons" ' +
    '(metric=clicks, groupBy=element), "busiest pages" (groupBy=route), trends (groupBy=hour|day), ' +
    'and specific signals via eventTypes (e.g. ["rage_click"] for rage clicks).',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['metric', 'groupBy'],
    properties: {
      metric: {
        type: 'string',
        enum: METRIC_NAMES,
        description:
          'events = all activity; people/sessions = distinct counts; friction = struggle signals; errors = JS errors',
      },
      groupBy: { type: 'string', enum: Object.keys(GROUPS) },
      ...WINDOW_PROPERTIES,
      route: { type: 'string', maxLength: 300, description: 'Route template, e.g. /projects/:id' },
      eventTypes: { type: 'array', maxItems: 20, items: { type: 'string', enum: EVENT_TYPES } },
      elementId: { type: 'string', maxLength: 16, description: 'Element id from another tool' },
      personId: { type: 'string', maxLength: 128, description: 'Person id from another tool' },
      limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max groups, default 10' },
    },
  },
  async execute(ctx, args) {
    const window = resolveWindow(args, ctx.now);
    const filters = filterSql(args);
    const where = ['project_id = {project:UInt32}', WINDOW_SQL, ...filters.where].join('\n  AND ');
    const params = { project: ctx.projectId, ...windowParams(window), ...filters.params };
    const metric = METRICS[args.metric];
    const group = GROUPS[args.groupBy];
    const label = describeQuery(args, window.label);

    const [total] = await select<{ n: number; n_people: number }>(
      ctx.ch,
      `SELECT ${metric} AS n, uniq(person_hash) AS n_people FROM events WHERE ${where}`,
      params,
      ctx.query,
    );
    const summary = {
      window: {
        from: new Date(window.start).toISOString(),
        to: new Date(window.end).toISOString(),
      },
      metric: args.metric,
      total: total?.n ?? 0,
      people: total?.n_people ?? 0,
    };
    if (!group) return { label, rows: null, data: summary };

    const rows = await select<GroupRow>(
      ctx.ch,
      `SELECT ${group.expr} AS g, ${metric} AS n, uniq(person_hash) AS n_people,
              max(user_id) AS uid, max(ts) AS last_ts
       FROM events
       WHERE ${where}${args.groupBy === 'element' ? ' AND element_id != 0' : ''}
       GROUP BY g
       HAVING n > 0
       ORDER BY ${group.order}
       LIMIT {limit:UInt32}`,
      {
        ...params,
        limit: args.limit ?? (args.groupBy === 'hour' || args.groupBy === 'day' ? 50 : 10),
      },
      ctx.query,
    );
    return {
      label,
      rows: rows.length,
      data: { ...summary, groupBy: args.groupBy, rows: await resolveRows(ctx, args.groupBy, rows) },
    };
  },
});

async function resolveRows(ctx: ToolContext, groupBy: GroupBy, rows: GroupRow[]) {
  if (groupBy === 'element') {
    const elements = await compactElements(
      ctx,
      rows.map((r) => Number(r.g)),
    );
    return rows.map((r) => ({
      element: elements.get(Number(r.g)),
      value: r.n,
      people: r.n_people,
      lastSeen: chTimeToIso(r.last_ts),
    }));
  }
  if (groupBy === 'person') {
    const names = await personNames(
      ctx,
      rows.map((r) => r.uid),
    );
    return rows.map((r) => {
      const name = r.uid ? names.get(r.uid) : undefined;
      return {
        personId: String(r.g),
        userId: r.uid || null,
        name: name?.name ?? null,
        email: name?.email ?? null,
        value: r.n,
        lastSeen: chTimeToIso(r.last_ts),
      };
    });
  }
  if (groupBy === 'hour') {
    return rows.map((r) => ({ hour: chTimeToIso(String(r.g)), value: r.n, people: r.n_people }));
  }
  if (groupBy === 'day')
    return rows.map((r) => ({ day: String(r.g), value: r.n, people: r.n_people }));
  const key = groupBy === 'route' ? 'route' : 'type';
  return rows.map((r) => ({ [key]: cut(String(r.g)), value: r.n, people: r.n_people }));
}

export function describeQuery(
  args: Pick<Args, 'metric' | 'groupBy' | 'route' | 'eventTypes'>,
  window: string,
): string {
  const types = args.eventTypes ?? [];
  const what =
    types.length === 1 && TYPE_LABEL[types[0]!]
      ? TYPE_LABEL[types[0]!]!
      : METRIC_LABEL[args.metric];
  const by: Record<GroupBy, string> = {
    none: what,
    person:
      args.metric === 'events' || args.metric === 'clicks'
        ? 'Most active people'
        : `${what} by person`,
    element: `${what} by element`,
    route: `${what} by page`,
    type: `${what} by type`,
    hour: `${what} per hour`,
    day: `${what} per day`,
  };
  const where = args.route ? ` on ${args.route}` : '';
  return `${by[args.groupBy]}${where} · ${window}`;
}
