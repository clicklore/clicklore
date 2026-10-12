import { select } from '../../clickhouse/client';
import { FRICTION_IN } from '../../queries/sql';
import { cut } from './resolve';
import { defineTool } from './types';
import {
  resolveWindow,
  WINDOW_PROPERTIES,
  WINDOW_SQL,
  type WindowArgs,
  windowParams,
} from './window';

interface Row {
  route: string;
  n_views: number;
  n_people: number;
  n_friction: number;
  n_quick_backs: number;
  avg_ms: number;
}

/** Page routes with traffic, friction and time on page; also how the model learns route names. */
export const listRoutes = defineTool<WindowArgs & { limit?: number }>({
  name: 'list_routes',
  description:
    'Pages (route templates like /projects/:id) with views, visitors, friction, quick backs and ' +
    'average time on page. Call this to learn the exact route names before filtering by route.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...WINDOW_PROPERTIES,
      limit: { type: 'integer', minimum: 1, maximum: 50 },
    },
  },
  async execute(ctx, args) {
    const window = resolveWindow(args, ctx.now);
    const rows = await select<Row>(
      ctx.ch,
      `SELECT route,
              countIf(type = 'pageview') AS n_views,
              uniqIf(person_hash, type = 'pageview') AS n_people,
              countIf(type IN (${FRICTION_IN})) AS n_friction,
              countIf(type = 'quick_back') AS n_quick_backs,
              avgIf(duration_ms, type = 'page_leave') AS avg_ms
       FROM events
       WHERE project_id = {project:UInt32} AND ${WINDOW_SQL} AND type != 'impressions'
       GROUP BY route
       ORDER BY n_views DESC
       LIMIT {limit:UInt32}`,
      { project: ctx.projectId, ...windowParams(window), limit: args.limit ?? 25 },
      ctx.query,
    );
    return {
      label: `Pages · ${window.label}`,
      rows: rows.length,
      data: rows.map((r) => ({
        route: cut(r.route),
        views: r.n_views,
        visitors: r.n_people,
        friction: r.n_friction,
        quickBacks: r.n_quick_backs,
        avgSeconds: Number.isFinite(r.avg_ms) ? Math.round(r.avg_ms / 1000) : null,
      })),
    };
  },
});
