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
import type { AiPurpose, AiUsage } from './usage';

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
 * The single entry point for model calls: refuses when AI is not configured, and records every
 * call (success or failure) for usage accounting.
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

  async assertWithinBudget(projectId: number): Promise<void> {
    this.requireEnabled();
    await this.usage.assertWithinBudget(projectId);
  }

  async withinBudget(projectId: number): Promise<boolean> {
    return this.enabled && (await this.usage.withinBudget(projectId));
  }

  async complete(meta: CallMeta, request: ChatRequest): Promise<Accounted<ChatResult>> {
    const client = this.requireEnabled();
    const started = performance.now();
    try {
      const result = await client.chat(request);
      const costUsd = await this.record(meta, client.model, result, true);
      return { value: result, costUsd };
    } catch (error) {
      await this.recordFailure(meta, client.model, started, estimateUsage(request, ''));
      throw error;
    }
  }

  /** Like `client.stream`, recording usage when the stream ends (or fails). */
  async *stream(
    meta: CallMeta,
    request: ChatRequest,
  ): AsyncGenerator<StreamEvent & { costUsd?: number }> {
    const client = this.requireEnabled();
    const started = performance.now();
    let streamed = '';
    try {
      for await (const event of client.stream(request)) {
        if (event.type === 'done') {
          yield { ...event, costUsd: await this.record(meta, client.model, event.result, true) };
        } else {
          streamed += event.text;
          yield event;
        }
      }
    } catch (error) {
      await this.recordFailure(meta, client.model, started, estimateUsage(request, streamed));
      throw error;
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

  private record(meta: CallMeta, model: string, result: ChatResult, ok: boolean): Promise<number> {
    return this.usage.record({ ...meta, model, usage: result.usage, ms: result.ms, ok });
  }

  private async recordFailure(
    meta: CallMeta,
    model: string,
    started: number,
    usage: TokenUsage,
  ): Promise<void> {
    await this.usage
      .record({ ...meta, model, usage, ms: Math.round(performance.now() - started), ok: false })
      .catch(() => undefined);
  }
}

/**
 * Failed, timed-out and cancelled calls report no usage, but the provider may still bill the
 * prompt and whatever was generated, so they count against the budget at ~4 characters a token.
 */
function estimateUsage(request: ChatRequest, output: string): TokenUsage {
  const prompt =
    JSON.stringify(request.messages).length + JSON.stringify(request.tools ?? []).length;
  return {
    inputTokens: Math.ceil(prompt / 4),
    cachedTokens: 0,
    outputTokens: Math.ceil(output.length / 4),
  };
}
