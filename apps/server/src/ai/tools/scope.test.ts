import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it } from 'vitest';
import type { ClickHouseClient } from '../../clickhouse/client';
import type { Schema } from '../repair';
import { runTool, TOOLS, type ToolContext } from '.';

/** Smallest valid arguments for a tool, from its schema. */
function minimalArgs(schema: Schema): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const key of schema.required ?? []) {
    const prop = schema.properties?.[key] ?? {};
    if (prop.enum) args[key] = prop.enum[0];
    else if (prop.type === 'number' || prop.type === 'integer') args[key] = prop.minimum ?? 1;
    else if (key === 'sessionId') args[key] = '0192a3b4-c5d6-7e8f-9a0b-1c2d3e4f5a6b';
    else args[key] = 'save';
  }
  return args;
}

describe('tool scoping', () => {
  it('every query a tool runs is bound to the asking project', async () => {
    const seen: Array<{ query: string; params: Record<string, unknown> }> = [];
    const ch = {
      query: async ({
        query,
        query_params,
      }: {
        query: string;
        query_params: Record<string, unknown>;
      }) => {
        seen.push({ query, params: query_params });
        return { json: async () => [] };
      },
    } as unknown as ClickHouseClient;
    const ctx: ToolContext = {
      ch,
      query: {},
      log: { warn: () => undefined } as unknown as FastifyBaseLogger,
      projectId: 7,
      now: Date.UTC(2026, 9, 10, 12),
      areas: async () => new Map(),
    };
    for (const tool of TOOLS) {
      const before = seen.length;
      await runTool(ctx, tool.name, JSON.stringify(minimalArgs(tool.parameters)));
      expect(seen.length, `${tool.name} ran no query`).toBeGreaterThan(before);
    }
    for (const { query, params } of seen) {
      expect(query).toMatch(/project_id = \{project:UInt32\}/);
      expect(params.project).toBe(7);
    }
  });
});
