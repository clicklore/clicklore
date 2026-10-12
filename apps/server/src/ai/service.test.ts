import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { Secret } from '../lib/secret';
import { FireworksClient } from './fireworks';
import { AiService } from './service';
import { AiUsage } from './usage';

function usageWith(tokensToday: number, limit = 1000) {
  const usage = new AiUsage({} as Db, limit);
  vi.spyOn(usage, 'today').mockResolvedValue({ tokens: tokensToday, costUsd: 0 });
  const record = vi.spyOn(usage, 'record').mockResolvedValue(0.001);
  return { usage, record };
}

const ok = () =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content: 'hi' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 2 },
    }),
  );

function service(usage: AiUsage, fetchImpl: typeof fetch = async () => ok()) {
  const client = new FireworksClient({
    apiKey: new Secret('k'),
    baseUrl: 'https://x',
    model: 'm',
    fetchImpl,
    sleep: async () => undefined,
    retries: 0,
  });
  return new AiService(client, usage);
}

describe('AiService', () => {
  it('enforces the daily token budget with a 429', async () => {
    const { usage } = usageWith(1000, 1000);
    const error = await service(usage)
      .assertWithinBudget(1)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 429, code: 'ai_budget_exceeded' });
    await expect(
      service(usageWith(999, 1000).usage).assertWithinBudget(1),
    ).resolves.toBeUndefined();
  });

  it('records successful and failed calls', async () => {
    const { usage, record } = usageWith(0);
    const ai = service(usage);
    const { value, costUsd } = await ai.complete(
      { projectId: 3, purpose: 'classify' },
      { messages: [], maxTokens: 5 },
    );
    expect(value.content).toBe('hi');
    expect(costUsd).toBe(0.001);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 3,
        purpose: 'classify',
        ok: true,
        usage: { inputTokens: 10, cachedTokens: 0, outputTokens: 2 },
      }),
    );

    const failing = service(usage, async () => new Response('nope', { status: 500 }));
    await expect(
      failing.complete({ projectId: 3, purpose: 'assistant' }, { messages: [], maxTokens: 5 }),
    ).rejects.toThrow();
    expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ ok: false, projectId: 3 }));
  });

  it('reports disabled AI and refuses calls with 503', async () => {
    const ai = new AiService(null, usageWith(0).usage);
    expect(ai.enabled).toBe(false);
    expect(await ai.status(1)).toMatchObject({ enabled: false, model: null });
    expect(() => ai.requireEnabled()).toThrow(
      expect.objectContaining({ status: 503, code: 'ai_disabled' }),
    );
  });
});
