import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { aiCalls, projects } from '../db/schema';
import { HttpError } from '../http/errors';
import { costUsd, type TokenUsage } from './pricing';

export type AiPurpose = 'assistant' | 'classify' | 'themes';

export interface DailyUsage {
  tokens: number;
  costUsd: number;
}

/** Daily token budgets (input + output, UTC days); a call must fit all three. */
export interface BudgetLimits {
  project: number;
  workspace: number;
  instance: number;
}

/** Tokens used today (including open reservations) in each budget scope of one project. */
export interface ScopeUsage {
  project: number;
  workspace: number;
  instance: number;
}

/** What a call is expected to cost at most: its prompt plus its full output allowance. */
export interface Reservation {
  id: string;
  projectId: number;
  tokens: number;
}

export interface Settlement {
  model: string;
  usage: TokenUsage;
  ms: number;
  ok: boolean;
}

const SCOPE_NAMES: Record<keyof BudgetLimits, string> = {
  project: 'this project',
  workspace: 'this workspace',
  instance: 'this Clicklore server',
};

/**
 * `pg_advisory_xact_lock` key ("clbudg" in hex): reservations take it so that checking the
 * budgets and inserting the reservation happen as one step across concurrent calls (and
 * instances). Model calls are rare, so one instance-wide lock costs nothing noticeable.
 */
const BUDGET_LOCK = 0x636c62756467;

/**
 * Usage accounting and daily token budgets per project, per workspace and per instance.
 *
 * Every model call reserves its estimated maximum first: inside one locked transaction the
 * budgets are checked against today's usage (open reservations included) and a `pending` row is
 * written. The row is then settled to the real usage (or, for a failed call, to an estimate of
 * what the provider may still bill), which releases the unused part. Concurrent calls therefore
 * see each other's reservations: the budget can only be overshot by the one call admitted while
 * it still had room, by at most that call's estimate. A process that dies mid-call leaves its
 * reservation counted for the rest of the day, which errs on the side of spending less.
 */
export class AiUsage {
  constructor(
    private readonly db: Db,
    readonly limits: BudgetLimits,
  ) {}

  /** The per-project limit (shown in the dashboard). */
  get dailyTokenLimit(): number {
    return this.limits.project;
  }

  /**
   * Reserves `estimate` tokens for a call on behalf of `projectId`, or throws 429
   * `ai_budget_exceeded` when any of its budgets is already used up today.
   */
  async reserve(
    projectId: number,
    purpose: AiPurpose,
    model: string,
    estimate: TokenUsage,
    now = new Date(),
  ): Promise<Reservation> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${BUDGET_LOCK})`);
      assertRoom(await scopeUsage(tx, projectId, now), this.limits);
      const [row] = await tx
        .insert(aiCalls)
        .values({
          projectId,
          purpose,
          model,
          inputTokens: estimate.inputTokens,
          cachedTokens: 0,
          outputTokens: estimate.outputTokens,
          costUsd: 0,
          ms: 0,
          ok: false,
          pending: true,
        })
        .returning({ id: aiCalls.id });
      return {
        id: row!.id,
        projectId,
        tokens: estimate.inputTokens + estimate.outputTokens,
      };
    });
  }

  /** Replaces a reservation with what the call really used; returns its cost in USD. */
  async settle(reservation: Reservation, call: Settlement): Promise<number> {
    const cost = costUsd(call.model, call.usage);
    await this.db
      .update(aiCalls)
      .set({
        model: call.model,
        inputTokens: call.usage.inputTokens,
        cachedTokens: call.usage.cachedTokens,
        outputTokens: call.usage.outputTokens,
        costUsd: cost,
        ms: call.ms,
        ok: call.ok,
        pending: false,
      })
      .where(eq(aiCalls.id, reservation.id));
    return cost;
  }

  /** Today's usage of one project (for the dashboard). */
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

  /**
   * Whether every budget of the project still has room. A pre-check for skipping work early
   * (the classifier, a question about to start); `reserve` is what enforces the budgets.
   */
  async withinBudget(projectId: number): Promise<boolean> {
    return exhaustedScope(await scopeUsage(this.db, projectId, new Date()), this.limits) === null;
  }

  /** Throws 429 `ai_budget_exceeded` once any of the project's budgets is used up today. */
  async assertWithinBudget(projectId: number): Promise<void> {
    assertRoom(await scopeUsage(this.db, projectId, new Date()), this.limits);
  }
}

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

async function scopeUsage(db: Db | Tx, projectId: number, now: Date): Promise<ScopeUsage> {
  const tokens = sql`${aiCalls.inputTokens} + ${aiCalls.outputTokens}`;
  const workspace = db
    .select({ id: projects.workspaceId })
    .from(projects)
    .where(eq(projects.id, projectId));
  const [row] = await db
    .select({
      instance: sql<string>`coalesce(sum(${tokens}), 0)`,
      workspace: sql<string>`coalesce(sum(${tokens}) filter (where ${projects.workspaceId} = (${workspace})), 0)`,
      project: sql<string>`coalesce(sum(${tokens}) filter (where ${aiCalls.projectId} = ${projectId}), 0)`,
    })
    .from(aiCalls)
    .innerJoin(projects, eq(projects.id, aiCalls.projectId))
    .where(gte(aiCalls.createdAt, startOfUtcDay(now)));
  return {
    project: Number(row?.project ?? 0),
    workspace: Number(row?.workspace ?? 0),
    instance: Number(row?.instance ?? 0),
  };
}

/** The widest budget scope that is used up, or null when all have room. */
export function exhaustedScope(used: ScopeUsage, limits: BudgetLimits): keyof BudgetLimits | null {
  for (const scope of ['instance', 'workspace', 'project'] as const) {
    if (used[scope] >= limits[scope]) return scope;
  }
  return null;
}

function assertRoom(used: ScopeUsage, limits: BudgetLimits): void {
  const scope = exhaustedScope(used, limits);
  if (scope) throw budgetExceeded(scope);
}

export function budgetExceeded(scope: keyof BudgetLimits): HttpError {
  return new HttpError(
    429,
    'ai_budget_exceeded',
    `The daily AI budget for ${SCOPE_NAMES[scope]} is used up. It resets at midnight UTC.`,
  );
}

export function isBudgetExceeded(error: unknown): boolean {
  return error instanceof HttpError && error.code === 'ai_budget_exceeded';
}

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
