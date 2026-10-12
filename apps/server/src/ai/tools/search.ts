import type { Scalar } from '@clicklore/protocol';
import { msToChTime, select } from '../../clickhouse/client';
import { queryPeople } from '../../queries/people';
import { parseRange } from '../../queries/range';
import { compactElements, cut } from './resolve';
import { defineTool } from './types';

interface ElementArgs {
  query: string;
  limit?: number;
}

export const searchElements = defineTool<ElementArgs>({
  name: 'search_elements',
  description:
    'Find elements (buttons, links, fields) by label, data-track name, component or source file. ' +
    'Returns ids to pass to other tools, plus clicks over the last 30 days.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['query'],
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 100 },
      limit: { type: 'integer', minimum: 1, maximum: 25 },
    },
  },
  async execute(ctx, args) {
    const matches = await select<{ element_id: number; n_clicks: number; n_people: number }>(
      ctx.ch,
      `SELECT e.element_id AS element_id, ifNull(d.n_clicks, 0) AS n_clicks, ifNull(d.n_people, 0) AS n_people
       FROM (
         SELECT element_id
         FROM elements
         WHERE project_id = {project:UInt32}
         GROUP BY element_id
         HAVING positionCaseInsensitiveUTF8(concat(argMax(label, updated_at), ' ', argMax(track, updated_at), ' ',
                  argMax(component, updated_at), ' ', argMax(source, updated_at)), {q:String}) > 0
       ) AS e
       LEFT JOIN (
         SELECT element_id, sum(clicks) AS n_clicks, uniqMerge(clickers) AS n_people
         FROM element_daily
         WHERE project_id = {project:UInt32} AND day >= toDate({now:DateTime64(3, 'UTC')}) - 30
         GROUP BY element_id
       ) AS d ON d.element_id = e.element_id
       ORDER BY n_clicks DESC
       LIMIT {limit:UInt32}`,
      { project: ctx.projectId, q: args.query, now: msToChTime(ctx.now), limit: args.limit ?? 10 },
      ctx.query,
    );
    const elements = await compactElements(
      ctx,
      matches.map((m) => m.element_id),
    );
    return {
      label: `Elements matching "${cut(args.query, 40)}"`,
      rows: matches.length,
      data: matches.map((m) => ({
        element: elements.get(m.element_id),
        clicks30d: m.n_clicks,
        people30d: m.n_people,
      })),
    };
  },
});

interface PeopleArgs {
  query: string;
  limit?: number;
}

export const searchPeople = defineTool<PeopleArgs>({
  name: 'search_people',
  description:
    'Find people by user id or by identify traits (name, email, plan, company...). ' +
    'Returns person ids for get_person / query_events, with activity over the last 90 days.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['query'],
    properties: {
      query: { type: 'string', minLength: 1, maxLength: 100 },
      limit: { type: 'integer', minimum: 1, maximum: 25 },
    },
  },
  async execute(ctx, args) {
    const result = await queryPeople(
      ctx.ch,
      ctx.projectId,
      parseRange({ range: '90d' }, new Date(ctx.now)),
      {
        q: args.query,
        limit: args.limit ?? 10,
        offset: 0,
      },
    );
    return {
      label: `People matching "${cut(args.query, 40)}"`,
      rows: result.rows.length,
      data: result.rows.map((p) => ({
        personId: p.personId,
        userId: p.userId,
        traits: compactTraits(p.traits),
        lastSeen: p.lastSeen,
        sessions: p.sessions,
        clicks: p.clicks,
        friction: p.friction,
      })),
    };
  },
});

export function compactTraits(traits: Record<string, Scalar>): Record<string, Scalar> {
  const out: Record<string, Scalar> = {};
  for (const [key, value] of Object.entries(traits).slice(0, 12)) {
    out[cut(key, 40)] = typeof value === 'string' ? cut(value, 80) : value;
  }
  return out;
}
