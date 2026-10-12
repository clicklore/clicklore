import type { ToolDefinition } from '../fireworks';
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
}

/** Validates (and repairs) the model's arguments, runs the tool, and never throws. */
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
    const message =
      error instanceof ToolInputError
        ? error.message
        : 'The query failed. Try different arguments.';
    return finish({
      label: `${name} failed`,
      ok: false,
      rows: null,
      content: JSON.stringify({ error: message }),
      repairs: parsed.repairs,
      args: parsed.value,
    });
  }
}

function capJson(data: unknown): string {
  const json = JSON.stringify(data);
  if (json.length <= MAX_RESULT_CHARS) return json;
  return JSON.stringify({
    truncated: true,
    note: 'Result was too large; narrow the query (smaller limit or window).',
    partial: json.slice(0, MAX_RESULT_CHARS),
  });
}
