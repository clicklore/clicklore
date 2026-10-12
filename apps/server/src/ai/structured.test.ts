import { describe, expect, it } from 'vitest';
import type { AiService } from './service';
import { completeJson } from './structured';
import { capJson } from './tools';

function fakeAi(content: string, finishReason = 'stop') {
  return {
    assertWithinBudget: async () => undefined,
    complete: async () => ({
      value: {
        content,
        toolCalls: [],
        finishReason,
        usage: { inputTokens: 1, cachedTokens: 0, outputTokens: 1 },
        ms: 1,
      },
      costUsd: 0,
    }),
  } as unknown as AiService;
}

const request = {
  system: 's',
  user: 'u',
  schema: { name: 'x', schema: {} },
  maxTokens: 10,
  temperature: 0,
  affinity: 'a',
};
const meta = { projectId: 1, purpose: 'themes' as const };

describe('completeJson', () => {
  it('parses the model output', async () => {
    await expect(completeJson(fakeAi('{"a":1}'), meta, request)).resolves.toEqual({ a: 1 });
  });

  it('fails instead of returning an empty result for cut or broken output', async () => {
    await expect(completeJson(fakeAi('{"a":', 'length'), meta, request)).rejects.toMatchObject({
      code: 'truncated',
    });
    await expect(completeJson(fakeAi('nope'), meta, request)).rejects.toMatchObject({
      code: 'bad_response',
    });
  });
});

describe('capJson', () => {
  it('drops rows from the largest list until the result fits', () => {
    const rows = Array.from({ length: 400 }, (_, i) => ({ id: i, label: 'x'.repeat(40) }));
    const out = JSON.parse(capJson({ window: '7d', rows }));
    expect(out.window).toBe('7d');
    expect(out.rows.length).toBeLessThan(400);
    expect(out.rows[0].id).toBe(0);
    expect(out.truncated.omittedRows).toBe(400 - out.rows.length);
  });

  it('passes small results through unchanged', () => {
    expect(capJson({ n: 1 })).toBe('{"n":1}');
  });
});
