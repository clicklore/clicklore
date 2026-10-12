import { select } from '../../clickhouse/client';
import { compactElements } from './resolve';
import { defineTool } from './types';
import { resolveWindow, WINDOW_PROPERTIES, type WindowArgs, windowDays } from './window';

interface Args extends WindowArgs {
  sort: 'least_used' | 'most_used' | 'most_seen';
  route?: string;
  minViewers?: number;
  limit?: number;
}

interface Row {
  element_id: number;
  n_clicks: number;
  n_clickers: number;
  n_viewers: number;
  n_impressions: number;
}

const ORDER: Record<Args['sort'], string> = {
  least_used: 'usage ASC, n_viewers DESC',
  most_used: 'n_clickers DESC, n_clicks DESC',
  most_seen: 'n_viewers DESC',
};

export const featureUsage = defineTool<Args>({
  name: 'feature_usage',
  description:
    'Usage of interactive elements (features): how many people saw each one vs clicked it. ' +
    'Use sort=least_used for "unused / ignored features", most_used for the most popular ones. ' +
    'Reads daily rollups, so the window is rounded to whole UTC days.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['sort'],
    properties: {
      sort: { type: 'string', enum: ['least_used', 'most_used', 'most_seen'] },
      ...WINDOW_PROPERTIES,
      route: {
        type: 'string',
        maxLength: 300,
        description: 'Only elements on this route template',
      },
      minViewers: {
        type: 'integer',
        minimum: 1,
        maximum: 100000,
        description:
          'Ignore elements seen by fewer people (default 3) so rare ones do not dominate',
      },
      limit: { type: 'integer', minimum: 1, maximum: 50 },
    },
  },
  async execute(ctx, args) {
    const window = resolveWindow(args, ctx.now, 720);
    const days = windowDays(window);
    const rows = await select<Row>(
      ctx.ch,
      `SELECT element_id,
              sum(clicks) AS n_clicks,
              uniqMerge(clickers) AS n_clickers,
              uniqMerge(viewers) AS n_viewers,
              sum(impressions) AS n_impressions,
              if(n_viewers = 0, 0, least(1, n_clickers / n_viewers)) AS usage
       FROM element_daily
       WHERE project_id = {project:UInt32} AND day BETWEEN {from:Date} AND {to:Date}
         ${args.route ? 'AND route = {route:String}' : ''}
       GROUP BY element_id
       HAVING n_viewers >= {minViewers:UInt32}
       ORDER BY ${ORDER[args.sort]}
       LIMIT {limit:UInt32}`,
      {
        project: ctx.projectId,
        ...days,
        route: args.route,
        minViewers: args.minViewers ?? 3,
        limit: args.limit ?? 10,
      },
      ctx.query,
    );
    const elements = await compactElements(
      ctx,
      rows.map((r) => r.element_id),
    );
    const title = {
      least_used: 'Least used features',
      most_used: 'Most used features',
      most_seen: 'Most seen features',
    };
    return {
      label: `${title[args.sort]}${args.route ? ` on ${args.route}` : ''} · ${days.from} – ${days.to}`,
      rows: rows.length,
      data: {
        days,
        rows: rows.map((r) => ({
          element: elements.get(r.element_id),
          clicks: r.n_clicks,
          clickers: r.n_clickers,
          viewers: r.n_viewers,
          usageRate:
            r.n_viewers === 0 ? null : Math.min(1, Number((r.n_clickers / r.n_viewers).toFixed(3))),
        })),
      },
    };
  },
});
