import type { ToolDefinition } from '../model';
import { repairArguments } from '../repair';
import { comparePeriods } from './compare';
import { featureUsage } from './feature-usage';
import { topInputValues } from './inputs';
import { getPerson, getSessionTrail } from './person';
import { queryEvents } from './query-events';
import { listRoutes } from './routes';
import { searchElements, searchPeople } from './search';
import { type Tool, type ToolContext, ToolInputError } from './types';

export type { ToolContext } from './types';

export const TOOLS: readonly Tool[] = [
  queryEvents,
  featureUsage,
  listRoutes,
  searchElements,
  searchPeople,
  getPerson,
  getSessionTrail,
  topInputValues,
  comparePeriods,
];

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export const TOOL_DEFINITIONS: ToolDefinition[] = TOOLS.map((t) => ({
  type: 'function',
  function: { name: t.name, description: t.description, parameters: { ...t.parameters } },
}));

/** Tool results are capped so one large answer cannot crowd out the rest of the context. */
const MAX_RESULT_CHARS = 8000;

export interface ToolRun {
  name: string;
  label: string;
  ok: boolean;
  rows: number | null;
  ms: number;
  /** JSON string returned to the model */
  content: string;
  repairs: string[];
  args: unknown;
  /** internal failure detail (logged and traced, never shown to the model) */
  error?: string;
}

/** Model-chosen queries get less time than dashboard reads. */
export const TOOL_QUERY_SETTINGS = { max_execution_time: 10 } as const;

/**
 * Validates (and repairs) the model's arguments and runs the tool. Failures become tool results
 * the model can react to; it only throws when the question itself was cancelled.
 */
export async function runTool(ctx: ToolContext, name: string, rawArgs: string): Promise<ToolRun> {
  const started = performance.now();
  const finish = (fields: Omit<ToolRun, 'ms' | 'name'>): ToolRun => ({
    name,
    ms: Math.round(performance.now() - started),
    ...fields,
  });
  const tool = BY_NAME.get(name);
  if (!tool) {
    return finish({
      label: `Unknown tool ${name}`,
      ok: false,
      rows: null,
      content: JSON.stringify({
        error: `Unknown tool "${name}". Available: ${[...BY_NAME.keys()].join(', ')}`,
      }),
      repairs: [],
      args: rawArgs,
    });
  }
  const parsed = repairArguments(tool.parameters, rawArgs);
  if (!parsed.ok) {
    return finish({
      label: `Retrying ${name}`,
      ok: false,
      rows: null,
      content: JSON.stringify({
        error: `${parsed.error} Fix the arguments and call ${name} again.`,
      }),
      repairs: [],
      args: rawArgs,
    });
  }
  try {
    const output = await tool.execute(ctx, parsed.value);
    return finish({
      label: output.label,
      ok: true,
      rows: output.rows,
      content: capJson(output.data),
      repairs: parsed.repairs,
      args: parsed.value,
    });
  } catch (error) {
    if (ctx.query.signal?.aborted) throw error;
    const input = error instanceof ToolInputError;
    if (!input)
      ctx.log.warn({ err: error, tool: name, args: parsed.value }, 'assistant tool failed');
    return finish({
      label: `${name} failed`,
      ok: false,
      rows: null,
      content: JSON.stringify({
        error: input ? error.message : 'The query failed. Try different arguments.',
      }),
      repairs: parsed.repairs,
      args: parsed.value,
      ...(!input && { error: error instanceof Error ? error.message : String(error) }),
    });
  }
}

/**
 * Keeps a result under the cap by dropping rows from its largest list (the lists are ranked, so
 * the tail goes first) and saying how many were left out. Anything else that is still too large
 * becomes an error the model can act on.
 */
export function capJson(data: unknown): string {
  const json = JSON.stringify(data);
  if (json.length <= MAX_RESULT_CHARS) return json;
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    const key = Object.keys(record)
      .filter((k) => Array.isArray(record[k]))
      .sort((a, b) => (record[b] as unknown[]).length - (record[a] as unknown[]).length)[0];
    if (key) {
      const rows = record[key] as unknown[];
      let keep = rows.length;
      while (keep > 0) {
        keep = Math.floor(keep * 0.8);
        const trimmed = JSON.stringify({
          ...record,
          [key]: rows.slice(0, keep),
          truncated: { omittedRows: rows.length - keep },
        });
        if (trimmed.length <= MAX_RESULT_CHARS) return trimmed;
      }
    }
  }
  return JSON.stringify({
    error: 'The result was too large. Narrow the query (smaller limit or window).',
  });
}
