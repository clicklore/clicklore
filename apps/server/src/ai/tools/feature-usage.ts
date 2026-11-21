import { select } from '../../clickhouse/client';
import { rangeForWindow } from '../../queries/range';
import { elementSource } from '../../queries/rollups';
import { ELEMENT_AUDIENCE, rangeParams } from '../../queries/sql';
import { compactElements } from './resolve';
import { defineTool } from './types';
import { resolveWindow, WINDOW_PROPERTIES, type WindowArgs } from './window';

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
  n_audience: number;
  usage_rate: number | null;
}

const ORDER: Record<Args['sort'], string> = {
  least_used: 'usage_rate ASC, n_audience DESC',
  most_used: 'n_clickers DESC, n_clicks DESC',
  most_seen: 'n_viewers DESC',
};

export const featureUsage = defineTool<Args>({
  name: 'feature_usage',
  description:
    'Usage is the share of people with a recorded impression or click who clicked the feature. ' +
    'Use sort=least_used for "unused / ignored features", most_used for the most popular ones.',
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
        description: 'Minimum people with a recorded impression (default 3)',
      },
      limit: { type: 'integer', minimum: 1, maximum: 50 },
    },
  },
  async execute(ctx, args) {
    const window = resolveWindow(args, ctx.now, 720);
    const range = rangeForWindow(window.start, window.end);
    const rows = await select<Row>(
      ctx.ch,
      `SELECT element_id,
              sum(clicks) AS n_clicks,
              uniqMerge(clickers) AS n_clickers,
              uniqMerge(viewers) AS n_viewers,
              ${ELEMENT_AUDIENCE} AS n_audience,
              n_clickers / nullIf(n_audience, 0) AS usage_rate
       FROM ${elementSource(range, args.route ? 'route = {route:String}' : '1')}
       GROUP BY element_id
       HAVING n_viewers >= {minViewers:UInt32}
       ORDER BY ${ORDER[args.sort]}
       LIMIT {limit:UInt32}`,
      {
        ...rangeParams(ctx.projectId, range),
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
      label: `${title[args.sort]}${args.route ? ` on ${args.route}` : ''} · ${window.label}`,
      rows: rows.length,
      data: {
        window: range.bounds,
        rows: rows.map((r) => ({
          element: elements.get(r.element_id),
          clicks: r.n_clicks,
          clickers: r.n_clickers,
          viewers: r.n_viewers,
          audience: r.n_audience,
          usageRate: r.usage_rate,
        })),
      },
    };
  },
});
