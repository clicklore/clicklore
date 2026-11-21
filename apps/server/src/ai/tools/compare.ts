import type { EventType } from '@clicklore/protocol';
import { msToChTime, select } from '../../clickhouse/client';
import { EVENT_TYPES, filterSql, METRIC_NAMES, METRICS, type Metric } from './query-events';
import { compactElements, cut } from './resolve';
import { defineTool } from './types';
import {
  MAX_WINDOW_HOURS,
  previousWindow,
  resolveWindow,
  WINDOW_SQL,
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
    const where = `project_id = {project:UInt32} AND ${WINDOW_SQL} AND ${filters.where.join(' AND ')}`;
    const params = {
      project: ctx.projectId,
      ...windowParams({ ...current, start: previous.start }),
      ...filters.params,
      split: msToChTime(current.start),
      limit: args.limit ?? 10,
    };
    const metric = METRICS[args.metric];
    const periodCounts = 'maxIf(n, cur) AS current_n, maxIf(n, NOT cur) AS previous_n';
    const [row] = await select<{ current_n: number; previous_n: number }>(
      ctx.ch,
      `SELECT ${periodCounts}
       FROM (
         SELECT ts >= {split:DateTime64(3, 'UTC')} AS cur, ${metric} AS n
         FROM events WHERE ${where}
         GROUP BY cur
       )`,
      params,
      ctx.query,
    );
    const totals = { current: row?.current_n ?? 0, previous: row?.previous_n ?? 0 };
    const label = `${args.metric} · ${current.label} vs the ${current.label.replace('last ', '')} before`;
    const summary = {
      metric: args.metric,
      ...totals,
      change: change(totals.current, totals.previous),
    };
    const groupBy = args.groupBy ?? 'none';
    if (groupBy === 'none') return { label, rows: null, data: summary };

    const expr = GROUP_EXPR[groupBy];
    const movers = await select<{ g: string | number; current_n: number; previous_n: number }>(
      ctx.ch,
      `SELECT g, ${periodCounts}
       FROM (
         SELECT ${expr} AS g, ts >= {split:DateTime64(3, 'UTC')} AS cur, ${metric} AS n
         FROM events WHERE ${where} ${groupBy === 'element' ? 'AND element_id != 0' : ''}
         GROUP BY g, cur
       )
       GROUP BY g
       HAVING current_n != previous_n
       ORDER BY abs(toInt64(current_n) - toInt64(previous_n)) DESC, g
       LIMIT {limit:UInt32}`,
      params,
      ctx.query,
    );
    const elements =
      groupBy === 'element'
        ? await compactElements(
            ctx,
            movers.map((m) => Number(m.g)),
          )
        : null;
    return {
      label: `${label} · by ${groupBy}`,
      rows: movers.length,
      data: {
        ...summary,
        movers: movers.map((m) => ({
          ...(elements ? { element: elements.get(Number(m.g)) } : { route: cut(String(m.g)) }),
          current: m.current_n,
          previous: m.previous_n,
          change: change(m.current_n, m.previous_n),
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
