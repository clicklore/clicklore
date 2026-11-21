import type { AssistantToolStep } from '@clicklore/protocol/api';
import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { ChatRequest, ChatResult, StreamEvent, ToolCall } from '../ai/model';
import type { AiService } from '../ai/service';
import type { ToolContext } from '../ai/tools';
import type { ClickHouseClient } from '../clickhouse/client';
import { HttpError } from '../http/errors';
import { BUDGET_STOP, MAX_TOOL_ROUNDS, RoundText, runAgent } from './agent';

interface ScriptedRound {
  text?: string[];
  calls?: ToolCall[];
}

/** An AiService double that plays back one scripted model round per `stream` call. */
function scriptedAi(rounds: ScriptedRound[], budget = { ok: true }) {
  const requests: ChatRequest[] = [];
  const ai = {
    async withinBudget() {
      return budget.ok;
    },
    async *stream(
      _meta: unknown,
      request: ChatRequest,
    ): AsyncGenerator<StreamEvent & { costUsd?: number }> {
      requests.push({ ...request, messages: [...request.messages] });
      const round = rounds.shift() ?? { text: ['(no more script)'] };
      for (const text of round.text ?? []) yield { type: 'delta', text };
      const result: ChatResult = {
        content: (round.text ?? []).join(''),
        toolCalls: round.calls ?? [],
        finishReason: round.calls?.length ? 'tool_calls' : 'stop',
        usage: { inputTokens: 100, cachedTokens: 0, outputTokens: 10 },
        ms: 5,
      };
      yield { type: 'done', result, costUsd: 0.001 };
    },
  };
  return { ai: ai as unknown as AiService, requests };
}

const silentLog = { warn: () => undefined } as unknown as FastifyBaseLogger;

/** ClickHouse double: every query returns the same rows. */
function fakeTools(rows: unknown[] = [{ n: 42, n_people: 7 }]): ToolContext {
  const ch = { query: async () => ({ json: async () => rows }) } as unknown as ClickHouseClient;
  return {
    ch,
    query: {},
    log: silentLog,
    projectId: 1,
    now: Date.UTC(2026, 9, 10, 12),
    areas: async () => new Map(),
  };
}

const call = (name: string, args: unknown, id = 'c1'): ToolCall => ({
  id,
  type: 'function',
  function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) },
});

async function run(rounds: ScriptedRound[], tools = fakeTools()) {
  const { ai, requests } = scriptedAi(rounds);
  const steps: AssistantToolStep[] = [];
  const deltas: string[] = [];
  const result = await runAgent({
    ai,
    tools,
    messages: [{ role: 'user', content: 'How many people today?' }],
    affinity: 't',
    signal: new AbortController().signal,
    onStep: (s) => steps.push(s),
    onDelta: (d) => deltas.push(d),
  });
  return { result, steps, deltas, requests };
}

describe('runAgent', () => {
  it('runs a tool round, feeds the result back, then streams the answer', async () => {
    const { result, steps, deltas, requests } = await run([
      {
        text: ["I'll check today's people."],
        calls: [call('query_events', { metric: 'people', groupBy: 'none', sinceHours: 24 })],
      },
      { text: ['**42** people ', 'were active today.'] },
    ]);
    expect(steps).toEqual([
      {
        name: 'query_events',
        label: 'People · last 24 hours',
        ok: true,
        rows: null,
        ms: expect.any(Number),
      },
    ]);
    // the pre-tool note is not part of the answer
    expect(result.content).toBe('**42** people were active today.');
    expect(deltas.join('')).toBe(result.content);
    expect(requests).toHaveLength(2);
    const toolMessage = requests[1]!.messages.at(-1)!;
    expect(toolMessage).toMatchObject({ role: 'tool', tool_call_id: 'c1' });
    expect(JSON.parse((toolMessage as { content: string }).content)).toMatchObject({
      total: 42,
      people: 7,
    });
    expect(result.usage).toMatchObject({ inputTokens: 200, outputTokens: 20, costUsd: 0.002 });
    expect(result.trace[0]).toMatchObject({ tool: 'query_events', ok: true });
  });

  it('repairs sloppy arguments and reports unrepairable ones back to the model', async () => {
    const { steps, requests } = await run([
      {
        calls: [
          call(
            'query_events',
            { metric: 'people', groupBy: 'none', sinceHours: '24', route: null },
            'a',
          ),
          call('query_events', { groupBy: 'person' }, 'b'),
        ],
      },
      { text: ['Done.'] },
    ]);
    expect(steps.map((s) => s.ok)).toEqual([true, false]);
    const results = requests[1]!.messages.filter((m) => m.role === 'tool');
    expect((results[1] as { content: string }).content).toContain('metric is required');
  });

  it('streams token by token without inserting separators inside an answer', async () => {
    const tokens = ['Only', ' two', ' people', '.\n\n|', ' Person', ' |', '\n|---|'];
    const { result, deltas } = await run([{ text: tokens }]);
    expect(result.content).toBe(tokens.join(''));
    expect(deltas.join('')).toBe(tokens.join(''));
  });

  it('keeps narration from tool-calling rounds out of the stored answer', async () => {
    const narration = "I'll check error counts by page.\n\n";
    const preface = 'x'.repeat(300);
    const { result, deltas } = await run(
      [
        { text: [narration], calls: [call('list_routes', {})] },
        { text: [preface], calls: [call('list_routes', {}, 'c2')] },
        { text: ['Final', ' answer.'] },
      ],
      fakeTools([]),
    );
    expect(result.content).toBe('Final answer.');
    // What streamed live is replaced on the client by the stored message on `done`.
    expect(deltas.join('')).toContain('Final answer.');
  });

  it('forces an answer without tools on the last round', async () => {
    const looping: ScriptedRound[] = Array.from({ length: MAX_TOOL_ROUNDS }, (_, i) => ({
      calls: [call('list_routes', {}, `c${i}`)],
    }));
    const { result, requests } = await run(
      [...looping, { text: ['Here is what I found.'] }],
      fakeTools([]),
    );
    expect(requests.at(-1)?.tools).toBeUndefined();
    expect(requests.slice(0, -1).every((r) => r.tools !== undefined)).toBe(true);
    expect(result.content).toBe('Here is what I found.');
  });

  it('runs at most the tool-call cap and answers the rest with a note', async () => {
    const many = Array.from({ length: 15 }, (_, i) => call('list_routes', {}, `c${i}`));
    const { steps, requests } = await run([{ calls: many }, { text: ['Done.'] }], fakeTools([]));
    expect(steps).toHaveLength(12);
    const replies = requests[1]!.messages.filter((m) => m.role === 'tool');
    expect(replies).toHaveLength(15);
    expect(replies.at(-1)?.content).toMatch(/limit reached/);
  });

  it('makes no further model call once the budget runs out mid-question', async () => {
    const budget = { ok: true };
    const { ai, requests } = scriptedAi(
      [{ calls: [call('list_routes', {})] }, { text: ['Partial answer.'] }],
      budget,
    );
    budget.ok = false;
    const result = await runAgent({
      ai,
      tools: fakeTools([]),
      messages: [{ role: 'user', content: 'Which pages?' }],
      affinity: 't',
      signal: new AbortController().signal,
      onStep: () => undefined,
      onDelta: () => undefined,
    });
    expect(requests).toHaveLength(1);
    expect(result.steps).toHaveLength(1);
    expect(result.content).toBe(BUDGET_STOP);
  });

  it('stops the same way when a later round is refused its budget reservation', async () => {
    const { ai, requests } = scriptedAi([
      { calls: [call('list_routes', {})] },
      { text: ['never sent'] },
    ]);
    const stream = ai.stream.bind(ai);
    let calls = 0;
    ai.stream = (meta, request) => {
      calls++;
      if (calls > 1) {
        // the reservation is taken when the stream is first read, before any event
        return (async function* () {
          yield* [];
          throw new HttpError(429, 'ai_budget_exceeded', 'used up');
        })();
      }
      return stream(meta, request);
    };
    const result = await runAgent({
      ai,
      tools: fakeTools([]),
      messages: [{ role: 'user', content: 'Which pages?' }],
      affinity: 't',
      signal: new AbortController().signal,
      onStep: () => undefined,
      onDelta: () => undefined,
    });
    expect(requests).toHaveLength(1);
    expect(result.content).toBe(BUDGET_STOP);
  });

  it('reports a refused first round as an error', async () => {
    const { ai } = scriptedAi([]);
    ai.stream = async function* () {
      yield* [];
      throw new HttpError(429, 'ai_budget_exceeded', 'used up');
    };
    await expect(
      runAgent({
        ai,
        tools: fakeTools([]),
        messages: [{ role: 'user', content: 'Which pages?' }],
        affinity: 't',
        signal: new AbortController().signal,
        onStep: () => undefined,
        onDelta: () => undefined,
      }),
    ).rejects.toMatchObject({ code: 'ai_budget_exceeded' });
  });

  it('answers with a fallback when the model returns nothing', async () => {
    const { result } = await run([{ text: [] }]);
    expect(result.content).toMatch(/couldn't put an answer together/);
  });
});

describe('RoundText', () => {
  it('holds short opening text and releases long or structured answers', () => {
    const out = vi.fn();
    const short = new RoundText(out);
    short.push("I'll look that up.");
    short.discardPending();
    expect(out).not.toHaveBeenCalled();

    const table = new RoundText(out);
    table.push('Top pages:');
    table.push('\n\n| Page |');
    expect(out).toHaveBeenCalledWith('Top pages:\n\n| Page |');
    table.push(' more');
    expect(out).toHaveBeenLastCalledWith(' more');
  });
});
