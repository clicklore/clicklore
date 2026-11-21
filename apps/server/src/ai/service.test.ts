import { describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/client';
import { HttpError } from '../http/errors';
import { Secret } from '../lib/secret';
import { FireworksClient } from './fireworks';
import type { ChatModel, ChatRequest, ChatResult, StreamEvent } from './model';
import type { TokenUsage } from './pricing';
import { AiService, estimateUsage } from './service';
import {
  type AiPurpose,
  AiUsage,
  type BudgetLimits,
  budgetExceeded,
  exhaustedScope,
  type Reservation,
  type Settlement,
} from './usage';

/**
 * In-memory stand-in for the Postgres ledger with the same contract: `reserve` checks today's
 * usage (open reservations included) and inserts as one step, the way the advisory lock makes it
 * one step in Postgres. It yields to the event loop first, so concurrent callers interleave.
 * (The SQL itself is covered by `usage.int.test.ts`.)
 */
class MemoryUsage extends AiUsage {
  readonly rows = new Map<string, { tokens: number; pending: boolean; ok: boolean }>();
  private lock: Promise<unknown> = Promise.resolve();
  private next = 0;

  constructor(limits: Partial<BudgetLimits> = {}) {
    super({} as Db, { project: 1_000_000, workspace: 1_000_000, instance: 1_000_000, ...limits });
  }

  used(): number {
    let sum = 0;
    for (const row of this.rows.values()) sum += row.tokens;
    return sum;
  }

  override reserve(
    projectId: number,
    _purpose: AiPurpose,
    _model: string,
    estimate: TokenUsage,
  ): Promise<Reservation> {
    const run = this.lock.then(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const used = this.used();
      const scope = exhaustedScope({ project: used, workspace: used, instance: used }, this.limits);
      if (scope) throw budgetExceeded(scope);
      const id = String(this.next++);
      const tokens = estimate.inputTokens + estimate.outputTokens;
      this.rows.set(id, { tokens, pending: true, ok: false });
      return { id, projectId, tokens };
    });
    this.lock = run.catch(() => undefined);
    return run;
  }

  override async settle(reservation: Reservation, call: Settlement): Promise<number> {
    this.rows.set(reservation.id, {
      tokens: call.usage.inputTokens + call.usage.outputTokens,
      pending: false,
      ok: call.ok,
    });
    return 0.001;
  }

  override async today() {
    return { tokens: this.used(), costUsd: 0 };
  }

  override async withinBudget(): Promise<boolean> {
    return this.used() < this.limits.project;
  }

  override async assertWithinBudget(): Promise<void> {
    if (!(await this.withinBudget())) throw budgetExceeded('project');
  }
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

const result = (usage: TokenUsage): ChatResult => ({
  content: 'ok',
  toolCalls: [],
  finishReason: 'stop',
  usage,
  ms: 3,
});

/** A model that answers after `delayMs`, so concurrent calls overlap like real ones. */
function slowModel(delayMs: number, usage: TokenUsage): ChatModel & { calls: number } {
  const model = {
    model: 'm',
    calls: 0,
    async chat(): Promise<ChatResult> {
      model.calls++;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return result(usage);
    },
    async *stream(): AsyncGenerator<StreamEvent> {
      model.calls++;
      yield { type: 'delta', text: 'partial answer' };
      yield { type: 'done', result: result(usage) };
    },
  };
  return model;
}

const request: ChatRequest = {
  messages: [{ role: 'user', content: 'x'.repeat(400) }],
  maxTokens: 50,
};

describe('AiService', () => {
  it('enforces the daily token budget with a 429', async () => {
    const usage = new MemoryUsage({ project: 1000 });
    usage.rows.set('a', { tokens: 1000, pending: false, ok: true });
    const error = await service(usage)
      .assertWithinBudget(1)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 429, code: 'ai_budget_exceeded' });
    usage.rows.set('a', { tokens: 999, pending: false, ok: true });
    await expect(service(usage).assertWithinBudget(1)).resolves.toBeUndefined();
  });

  it('reserves prompt + output allowance, then settles to the real usage', async () => {
    const usage = new MemoryUsage();
    const reserve = vi.spyOn(usage, 'reserve');
    const settle = vi.spyOn(usage, 'settle');
    const ai = service(usage);
    const { value, costUsd } = await ai.complete({ projectId: 3, purpose: 'classify' }, request);
    expect(value.content).toBe('hi');
    expect(costUsd).toBe(0.001);
    expect(reserve).toHaveBeenCalledWith(3, 'classify', 'm', {
      ...estimateUsage(request, ''),
      outputTokens: 50,
    });
    expect(settle).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 3 }),
      expect.objectContaining({
        ok: true,
        usage: { inputTokens: 10, cachedTokens: 0, outputTokens: 2 },
      }),
    );
    expect(usage.used()).toBe(12);
    expect([...usage.rows.values()].every((r) => !r.pending)).toBe(true);
  });

  it('settles a failed call to its estimate, releasing the rest of the reservation', async () => {
    const usage = new MemoryUsage();
    const failing = service(usage, async () => new Response('nope', { status: 500 }));
    await expect(
      failing.complete({ projectId: 3, purpose: 'assistant' }, request),
    ).rejects.toThrow();
    const [row] = [...usage.rows.values()];
    expect(row).toMatchObject({ pending: false, ok: false });
    expect(row!.tokens).toBe(estimateUsage(request, '').inputTokens);
  });

  it('never calls the provider when the reservation is refused', async () => {
    const usage = new MemoryUsage({ project: 1000 });
    usage.rows.set('a', { tokens: 1000, pending: false, ok: true });
    const model = slowModel(0, { inputTokens: 1, cachedTokens: 0, outputTokens: 1 });
    const ai = new AiService(model, usage);
    await expect(ai.complete({ projectId: 1, purpose: 'themes' }, request)).rejects.toMatchObject({
      code: 'ai_budget_exceeded',
    });
    const stream = ai.stream({ projectId: 1, purpose: 'assistant' }, request);
    await expect(stream.next()).rejects.toMatchObject({ code: 'ai_budget_exceeded' });
    expect(model.calls).toBe(0);
  });

  it('settles a stream the consumer abandons to what was generated', async () => {
    const usage = new MemoryUsage();
    const ai = new AiService(
      slowModel(0, { inputTokens: 1, cachedTokens: 0, outputTokens: 1 }),
      usage,
    );
    for await (const event of ai.stream({ projectId: 1, purpose: 'assistant' }, request)) {
      if (event.type === 'delta') break;
    }
    const [row] = [...usage.rows.values()];
    expect(row).toMatchObject({ pending: false, ok: false });
    expect(row!.tokens).toBe(estimateUsage(request, 'partial answer').inputTokens + 4);
  });

  it('keeps concurrent calls from overshooting the budget by more than one estimate', async () => {
    const limit = 2_000;
    const usage = new MemoryUsage({ project: limit });
    // Calls take long enough that none finishes before all 40 have tried to start, which is
    // exactly when a read-then-compare check (settled usage only) would let every one through.
    const model = slowModel(200, { inputTokens: 100, cachedTokens: 0, outputTokens: 40 });
    const ai = new AiService(model, usage);
    const estimate = estimateUsage(request, '').inputTokens + request.maxTokens;
    let peak = 0;
    const reserve = usage.reserve.bind(usage);
    usage.reserve = async (...args) => {
      const reservation = await reserve(...args);
      peak = Math.max(peak, usage.used());
      return reservation;
    };

    const outcomes = await Promise.allSettled(
      Array.from({ length: 40 }, () => ai.complete({ projectId: 1, purpose: 'classify' }, request)),
    );
    const admitted = outcomes.filter((o) => o.status === 'fulfilled').length;
    const refused = outcomes.filter(
      (o) => o.status === 'rejected' && (o.reason as HttpError).code === 'ai_budget_exceeded',
    ).length;

    expect(admitted + refused).toBe(40);
    expect(admitted).toBe(Math.ceil(limit / estimate));
    expect(model.calls).toBe(admitted);
    // usage (reservations included) never passed the limit by more than one call's estimate
    expect(peak).toBeGreaterThanOrEqual(limit);
    expect(peak).toBeLessThan(limit + estimate);
  });

  it('reports disabled AI and refuses calls with 503', async () => {
    const ai = new AiService(null, new MemoryUsage());
    expect(ai.enabled).toBe(false);
    expect(await ai.status(1)).toMatchObject({ enabled: false, model: null });
    expect(() => ai.requireEnabled()).toThrow(
      expect.objectContaining({ status: 503, code: 'ai_disabled' }),
    );
  });
});

describe('exhaustedScope', () => {
  const limits = { project: 100, workspace: 200, instance: 300 };

  it('reports the widest exhausted budget', () => {
    expect(exhaustedScope({ project: 99, workspace: 199, instance: 299 }, limits)).toBeNull();
    expect(exhaustedScope({ project: 100, workspace: 10, instance: 10 }, limits)).toBe('project');
    expect(exhaustedScope({ project: 100, workspace: 200, instance: 10 }, limits)).toBe(
      'workspace',
    );
    expect(exhaustedScope({ project: 100, workspace: 200, instance: 300 }, limits)).toBe(
      'instance',
    );
  });

  it('names the exhausted scope in the error', () => {
    expect(budgetExceeded('instance').message).toContain('this Clicklore server');
    expect(budgetExceeded('workspace').message).toContain('this workspace');
    expect(budgetExceeded('project').message).toContain('this project');
  });
});
