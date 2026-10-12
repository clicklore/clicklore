import type { EventType } from '@clicklore/protocol';
import { select } from '../../clickhouse/client';
import { EVENT_TYPES, filterSql, METRIC_NAMES, METRICS, type Metric } from './query-events';
import { compactElements, cut } from './resolve';
import { defineTool } from './types';
import {
  MAX_WINDOW_HOURS,
  previousWindow,
  resolveWindow,
  WINDOW_SQL,
  type Window,
  windowParams,
} from './window';

interface Args {
  metric: Metric;
  hours: number;
  groupBy?: 'none' | 'route' | 'element';
  route?: string;
  eventTypes?: EventType[];
  limit?: number;
}

const GROUP_EXPR = { route: 'route', element: 'element_id' } as const;
const CANDIDATES = 500;

export const comparePeriods = defineTool<Args>({
  name: 'compare_periods',
  description:
    'Compare a metric between the last N hours and the N hours before (e.g. this week vs last ' +
    'week = hours 168). With groupBy=route|element, returns the biggest movers.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['metric', 'hours'],
    properties: {
      metric: { type: 'string', enum: METRIC_NAMES },
      hours: { type: 'number', minimum: 1, maximum: MAX_WINDOW_HOURS / 2 },
      groupBy: { type: 'string', enum: ['none', 'route', 'element'] },
      route: { type: 'string', maxLength: 300 },
      eventTypes: { type: 'array', maxItems: 20, items: { type: 'string', enum: EVENT_TYPES } },
      limit: { type: 'integer', minimum: 1, maximum: 25 },
    },
  },
  async execute(ctx, args) {
    const current = resolveWindow({ sinceHours: args.hours }, ctx.now);
    const previous = previousWindow(current);
    const filters = filterSql(args);
    const run = (w: Window, group?: string) =>
      select<{ g: string | number; n: number }>(
        ctx.ch,
        `SELECT ${group ?? "''"} AS g, ${METRICS[args.metric]} AS n
         FROM events
         WHERE project_id = {project:UInt32} AND ${WINDOW_SQL} AND ${filters.where.join(' AND ')}
           ${group === 'element_id' ? 'AND element_id != 0' : ''}
         GROUP BY g
         ORDER BY n DESC
         LIMIT ${CANDIDATES}`,
        { project: ctx.projectId, ...windowParams(w), ...filters.params },
        ctx.query,
      );

    const [now, before] = await Promise.all([run(current), run(previous)]);
    const totals = { current: now[0]?.n ?? 0, previous: before[0]?.n ?? 0 };
    const label = `${args.metric} · ${current.label} vs the ${current.label.replace('last ', '')} before`;
    const summary = {
      metric: args.metric,
      ...totals,
      change: change(totals.current, totals.previous),
    };
    const groupBy = args.groupBy ?? 'none';
    if (groupBy === 'none') return { label, rows: null, data: summary };

    const expr = GROUP_EXPR[groupBy];
    const [a, b] = await Promise.all([run(current, expr), run(previous, expr)]);
    const prev = new Map(b.map((r) => [String(r.g), r.n]));
    const keys = new Set([...a.map((r) => String(r.g)), ...prev.keys()]);
    const cur = new Map(a.map((r) => [String(r.g), r.n]));
    const movers = [...keys]
      .map((key) => ({ key, current: cur.get(key) ?? 0, previous: prev.get(key) ?? 0 }))
      .sort((x, y) => Math.abs(y.current - y.previous) - Math.abs(x.current - x.previous))
      .slice(0, args.limit ?? 10);
    const elements =
      groupBy === 'element'
        ? await compactElements(
            ctx,
            movers.map((m) => Number(m.key)),
          )
        : null;
    return {
      label: `${label} · by ${groupBy}`,
      rows: movers.length,
      data: {
        ...summary,
        movers: movers.map((m) => ({
          ...(elements ? { element: elements.get(Number(m.key)) } : { route: cut(m.key) }),
          current: m.current,
          previous: m.previous,
          change: change(m.current, m.previous),
        })),
      },
    };
  },
});

/** Relative change, e.g. "+23%", or "new" when there was nothing before. */
function change(current: number, previous: number): string {
  if (previous === 0) return current === 0 ? '0%' : 'new';
  const pct = Math.round(((current - previous) / previous) * 100);
  return `${pct > 0 ? '+' : ''}${pct}%`;
}
