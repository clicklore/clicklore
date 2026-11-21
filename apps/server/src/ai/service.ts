import type { AiStatusResponse } from '@clicklore/protocol/api';
import { HttpError } from '../http/errors';
import {
  AiError,
  type ChatModel,
  type ChatRequest,
  type ChatResult,
  type StreamEvent,
} from './model';
import type { TokenUsage } from './pricing';
import type { AiPurpose, AiUsage, Reservation } from './usage';

export interface CallMeta {
  projectId: number;
  purpose: AiPurpose;
}

export interface Accounted<T> {
  value: T;
  costUsd: number;
}

/** A model call that failed for a reason worth showing to the user (rendered as an SSE error). */
export function aiHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  if (error instanceof AiError) {
    if (error.code === 'timeout')
      return new HttpError(504, 'ai_timeout', 'The AI model took too long to answer');
    if (error.code === 'aborted') return new HttpError(499, 'ai_aborted', 'Cancelled');
    if (error.code === 'truncated' || error.code === 'bad_response') {
      return new HttpError(
        502,
        'ai_bad_response',
        'The AI model gave an unusable answer. Try again.',
      );
    }
    return new HttpError(
      502,
      'ai_unavailable',
      'The AI model is unavailable right now. Try again shortly.',
    );
  }
  return new HttpError(500, 'internal', 'Internal server error');
}

/**
 * The single entry point for model calls: refuses when AI is not configured, reserves budget
 * before every call (429 `ai_budget_exceeded` when a daily budget is used up) and settles every
 * call (success, failure or abandoned stream) to its real or estimated usage.
 */
export class AiService {
  constructor(
    private readonly client: ChatModel | null,
    readonly usage: AiUsage,
  ) {}

  get enabled(): boolean {
    return this.client !== null;
  }

  get model(): string | null {
    return this.client?.model ?? null;
  }

  requireEnabled(): ChatModel {
    if (!this.client) {
      throw new HttpError(503, 'ai_disabled', 'AI features are not configured on this server');
    }
    return this.client;
  }

  /** Early refusal before starting work; the reservation inside each call is what enforces. */
  async assertWithinBudget(projectId: number): Promise<void> {
    this.requireEnabled();
    await this.usage.assertWithinBudget(projectId);
  }

  async withinBudget(projectId: number): Promise<boolean> {
    return this.enabled && (await this.usage.withinBudget(projectId));
  }

  async complete(meta: CallMeta, request: ChatRequest): Promise<Accounted<ChatResult>> {
    const client = this.requireEnabled();
    const reservation = await this.reserve(meta, client.model, request);
    const started = performance.now();
    let result: ChatResult;
    try {
      result = await client.chat(request);
    } catch (error) {
      await this.settleFailure(reservation, client.model, started, estimateUsage(request, ''));
      throw error;
    }
    const costUsd = await this.settle(reservation, client.model, result);
    return { value: result, costUsd };
  }

  /** Like `client.stream`, settling usage when the stream ends, fails or is abandoned. */
  async *stream(
    meta: CallMeta,
    request: ChatRequest,
  ): AsyncGenerator<StreamEvent & { costUsd?: number }> {
    const client = this.requireEnabled();
    const reservation = await this.reserve(meta, client.model, request);
    const started = performance.now();
    let streamed = '';
    let settled = false;
    try {
      for await (const event of client.stream(request)) {
        if (event.type === 'done') {
          settled = true;
          yield { ...event, costUsd: await this.settle(reservation, client.model, event.result) };
        } else {
          streamed += event.text;
          yield event;
        }
      }
    } finally {
      // failed, or the consumer stopped reading: count what the provider may still bill
      if (!settled) {
        await this.settleFailure(
          reservation,
          client.model,
          started,
          estimateUsage(request, streamed),
        );
      }
    }
  }

  async status(projectId: number): Promise<AiStatusResponse> {
    const today = this.enabled ? await this.usage.today(projectId) : { tokens: 0, costUsd: 0 };
    return {
      enabled: this.enabled,
      model: this.model,
      usageToday: { ...today, limitTokens: this.usage.dailyTokenLimit },
    };
  }

  /** Reserves the prompt plus the whole output allowance. */
  private reserve(meta: CallMeta, model: string, request: ChatRequest): Promise<Reservation> {
    return this.usage.reserve(meta.projectId, meta.purpose, model, {
      ...estimateUsage(request, ''),
      outputTokens: request.maxTokens,
    });
  }

  private settle(reservation: Reservation, model: string, result: ChatResult): Promise<number> {
    return this.usage.settle(reservation, { model, usage: result.usage, ms: result.ms, ok: true });
  }

  private async settleFailure(
    reservation: Reservation,
    model: string,
    started: number,
    usage: TokenUsage,
  ): Promise<void> {
    // If this fails too, the reservation stays counted at its estimate: errs on the safe side.
    await this.usage
      .settle(reservation, { model, usage, ms: Math.round(performance.now() - started), ok: false })
      .catch(() => undefined);
  }
}

/**
 * The prompt at ~4 characters a token, plus `output` generated so far. Reservations add the full
 * output allowance on top. Failed, timed-out and cancelled calls report no usage, but the provider
 * may still bill the prompt and whatever was generated, so they are settled to this estimate.
 */
export function estimateUsage(request: ChatRequest, output: string): TokenUsage {
  const prompt =
    JSON.stringify(request.messages).length +
    JSON.stringify(request.tools ?? []).length +
    JSON.stringify(request.schema ?? null).length;
  return {
    inputTokens: Math.ceil(prompt / 4),
    cachedTokens: 0,
    outputTokens: Math.ceil(output.length / 4),
  };
}
