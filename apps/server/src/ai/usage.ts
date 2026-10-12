import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { aiCalls } from '../db/schema';
import { HttpError } from '../http/errors';
import { costUsd, type TokenUsage } from './pricing';

export type AiPurpose = 'assistant' | 'classify' | 'themes';

export interface CallRecord {
  projectId: number;
  purpose: AiPurpose;
  model: string;
  usage: TokenUsage;
  ms: number;
  ok: boolean;
}

export interface DailyUsage {
  tokens: number;
  costUsd: number;
}

/** Usage accounting per model call and the per-project daily token budget (UTC days). */
export class AiUsage {
  constructor(
    private readonly db: Db,
    readonly dailyTokenLimit: number,
  ) {}

  async record(call: CallRecord): Promise<number> {
    const cost = costUsd(call.model, call.usage);
    await this.db.insert(aiCalls).values({
      projectId: call.projectId,
      purpose: call.purpose,
      model: call.model,
      inputTokens: call.usage.inputTokens,
      cachedTokens: call.usage.cachedTokens,
      outputTokens: call.usage.outputTokens,
      costUsd: cost,
      ms: call.ms,
      ok: call.ok,
    });
    return cost;
  }

  async today(projectId: number, now = new Date()): Promise<DailyUsage> {
    const [row] = await this.db
      .select({
        tokens: sql<string>`coalesce(sum(${aiCalls.inputTokens} + ${aiCalls.outputTokens}), 0)`,
        cost: sql<string>`coalesce(sum(${aiCalls.costUsd}), 0)`,
      })
      .from(aiCalls)
      .where(and(eq(aiCalls.projectId, projectId), gte(aiCalls.createdAt, startOfUtcDay(now))));
    return { tokens: Number(row?.tokens ?? 0), costUsd: Number(row?.cost ?? 0) };
  }

  async withinBudget(projectId: number): Promise<boolean> {
    const { tokens } = await this.today(projectId);
    return tokens < this.dailyTokenLimit;
  }

  /** Throws 429 `ai_budget_exceeded` once today's tokens reach the limit. */
  async assertWithinBudget(projectId: number): Promise<void> {
    if (!(await this.withinBudget(projectId))) {
      throw new HttpError(
        429,
        'ai_budget_exceeded',
        'The daily AI budget for this project is used up. It resets at midnight UTC.',
      );
    }
  }
}

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
