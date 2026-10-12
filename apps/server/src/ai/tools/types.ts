import type { FastifyBaseLogger } from 'fastify';
import type { ClickHouseClient, SelectOptions } from '../../clickhouse/client';
import type { Schema } from '../repair';

/** What every tool runs with. The project id comes from the authorised request, never the model. */
export interface ToolContext {
  ch: ClickHouseClient;
  /** options for the tools' own queries: a tighter time limit and the question's abort signal */
  query: SelectOptions;
  log: FastifyBaseLogger;
  projectId: number;
  /** ms epoch; fixed per question so all tools see the same "now" */
  now: number;
  /** AI feature areas for element ids (empty when not classified yet) */
  areas(ids: number[]): Promise<Map<number, string>>;
}

export interface ToolOutput {
  /** human description for the UI step, e.g. "Most active people · last 6 hours" */
  label: string;
  /** rows returned (null when not a list) */
  rows: number | null;
  /** compact JSON-serialisable result for the model */
  data: unknown;
}

export interface Tool {
  name: string;
  description: string;
  parameters: Schema;
  /** `args` have been validated (and repaired) against `parameters`. */
  execute(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolOutput>;
}

/** Declares a tool with a typed executor; the cast is safe because args were schema-validated. */
export function defineTool<A>(tool: {
  name: string;
  description: string;
  parameters: Schema;
  execute(ctx: ToolContext, args: A): Promise<ToolOutput>;
}): Tool {
  return {
    ...tool,
    execute: (ctx, args) => tool.execute(ctx, args as A),
  };
}

/** Raised for problems the model can fix (unknown id, bad window); returned as the tool result. */
export class ToolInputError extends Error {
  override name = 'ToolInputError';
}
