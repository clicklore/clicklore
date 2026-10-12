import { parseElementId } from '@clicklore/protocol';
import { select } from '../../clickhouse/client';
import { compactElements, cut } from './resolve';
import { defineTool, ToolInputError } from './types';
import {
  resolveWindow,
  WINDOW_PROPERTIES,
  WINDOW_SQL,
  type WindowArgs,
  windowParams,
} from './window';

interface Args extends WindowArgs {
  elementId?: string;
  query?: string;
  limit?: number;
}

interface Row {
  element_id: number;
  v: string;
  n: number;
  n_people: number;
}

export const topInputValues = defineTool<Args>({
  name: 'top_input_values',
  description:
    'What people typed or chose in form fields and search boxes (only for fields with value ' +
    'capture enabled). Group by field, or pass elementId for one field. `query` filters values.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      elementId: { type: 'string', maxLength: 16 },
      query: { type: 'string', maxLength: 100, description: 'Only values containing this text' },
      ...WINDOW_PROPERTIES,
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 50,
        description: 'Values to return, default 20',
      },
    },
  },
  async execute(ctx, args) {
    const window = resolveWindow(args, ctx.now, 720);
    const element = args.elementId === undefined ? undefined : parseElementId(args.elementId);
    if (element === null) throw new ToolInputError(`Unknown element id "${args.elementId}"`);
    const rows = await select<Row>(
      ctx.ch,
      `SELECT element_id, value AS v, count() AS n, uniq(person_hash) AS n_people
       FROM events
       WHERE project_id = {project:UInt32} AND ${WINDOW_SQL}
         AND type = 'field_value'
         ${element === undefined ? '' : 'AND element_id = {element:UInt64}'}
         ${args.query ? 'AND positionCaseInsensitiveUTF8(value, {q:String}) > 0' : ''}
       GROUP BY element_id, v
       ORDER BY n DESC
       LIMIT {limit:UInt32}`,
      {
        project: ctx.projectId,
        ...windowParams(window),
        element,
        q: args.query,
        limit: args.limit ?? 20,
      },
      ctx.query,
    );
    const elements = await compactElements(ctx, [...new Set(rows.map((r) => r.element_id))]);
    return {
      label: `Entered values${args.query ? ` matching "${cut(args.query, 30)}"` : ''} · ${window.label}`,
      rows: rows.length,
      data: rows.map((r) => ({
        field: elements.get(r.element_id)?.label ?? null,
        fieldId: r.element_id.toString(36),
        value: cut(r.v, 160),
        count: r.n,
        people: r.n_people,
      })),
    };
  },
});
