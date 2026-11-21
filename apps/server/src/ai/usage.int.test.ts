import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../config';
import { createPostgres, migratePostgres, type Postgres } from '../db/client';
import { aiCalls, projects, workspaces } from '../db/schema';
import type { HttpError } from '../http/errors';
import { integrationInfra } from '../testing/infra';
import { createScratchDatabase, type ScratchDatabase } from '../testing/scratch-db';
import type { TokenUsage } from './pricing';
import { AiUsage, type BudgetLimits } from './usage';

/**
 * Budget reservations against real Postgres, in an empty scratch database so today's
 * instance-wide usage starts at zero. Skipped automatically when the infra is down.
 */

const base = loadConfig();
const reachable = await integrationInfra(base);

const estimate: TokenUsage = { inputTokens: 100, cachedTokens: 0, outputTokens: 50 }; // 150
const actual: TokenUsage = { inputTokens: 80, cachedTokens: 0, outputTokens: 20 }; // 100

describe.skipIf(!reachable)('AI budget reservations (integration)', () => {
  let scratch: ScratchDatabase;
  let pg: Postgres;
  // workspace A holds projects a1 and a2; workspace B holds b1
  let a1: number;
  let a2: number;
  let b1: number;

  beforeAll(async () => {
    scratch = await createScratchDatabase(base.databaseUrl);
    pg = createPostgres(scratch.url, { max: 20 });
    await migratePostgres(pg);
    const [wa, wb] = await pg.db
      .insert(workspaces)
      .values([{ name: 'A' }, { name: 'B' }])
      .returning({ id: workspaces.id });
    const rows = await pg.db
      .insert(projects)
      .values([
        { workspaceId: wa!.id, name: 'a1', key: 'cl_test_a1' },
        { workspaceId: wa!.id, name: 'a2', key: 'cl_test_a2' },
        { workspaceId: wb!.id, name: 'b1', key: 'cl_test_b1' },
      ])
      .returning({ id: projects.id });
    [a1, a2, b1] = rows.map((r) => r.id) as [number, number, number];
  });

  afterAll(async () => {
    await pg?.close();
    await scratch?.drop();
  });

  const reset = () => pg.db.delete(aiCalls);
  const usage = (limits: Partial<BudgetLimits>) =>
    new AiUsage(pg.db, { project: 1e9, workspace: 1e9, instance: 1e9, ...limits });

  async function race(ai: AiUsage, projectIds: number[]) {
    const outcomes = await Promise.allSettled(
      projectIds.map((id) => ai.reserve(id, 'assistant', 'm', estimate)),
    );
    for (const o of outcomes) {
      if (o.status === 'rejected') {
        expect((o.reason as HttpError).code).toBe('ai_budget_exceeded');
      }
    }
    return outcomes.flatMap((o) => (o.status === 'fulfilled' ? [o.value] : []));
  }

  it('admits concurrent reservations only while the project budget has room', async () => {
    await reset();
    const ai = usage({ project: 1_000 });
    const admitted = await race(ai, Array(30).fill(a1));
    // 7 × 150 = 1050: the last admitted call saw 900 < 1000; nothing beyond one estimate over
    expect(admitted).toHaveLength(7);
    const today = await ai.today(a1);
    expect(today.tokens).toBe(1_050);
    expect(today.tokens).toBeLessThan(1_000 + 150);
    expect(await ai.withinBudget(a1)).toBe(false);
    // the other projects have their own budget
    expect(await ai.withinBudget(a2)).toBe(true);
  });

  it('settles reservations to the real usage, releasing the difference', async () => {
    await reset();
    const ai = usage({ project: 1_000 });
    const admitted = await race(ai, Array(30).fill(a1));
    expect(admitted).toHaveLength(7);
    await Promise.all(
      admitted.map((r) => ai.settle(r, { model: 'm', usage: actual, ms: 5, ok: true })),
    );
    expect((await ai.today(a1)).tokens).toBe(700);
    const pending = await pg.sql<{ n: string }[]>`SELECT count(*) AS n FROM ai_calls WHERE pending`;
    expect(Number(pending[0]!.n)).toBe(0);
    // room again: 700 < 1000 admits two more (700 + 150 + 150 = 1000)
    expect(await race(ai, Array(10).fill(a1))).toHaveLength(2);
  });

  it('shares the workspace budget across its projects', async () => {
    await reset();
    const ai = usage({ workspace: 1_000 });
    const admitted = await race(
      ai,
      Array.from({ length: 30 }, (_, n) => (n % 2 ? a1 : a2)),
    );
    expect(admitted).toHaveLength(7);
    // workspace B is unaffected
    expect(await race(ai, [b1])).toHaveLength(1);
  });

  it('caps the whole instance across workspaces', async () => {
    await reset();
    const ai = usage({ instance: 1_000 });
    const admitted = await race(
      ai,
      Array.from({ length: 30 }, (_, n) => [a1, a2, b1][n % 3]!),
    );
    expect(admitted).toHaveLength(7);
    const error = await ai.reserve(b1, 'classify', 'm', estimate).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 429, code: 'ai_budget_exceeded' });
    expect((error as Error).message).toContain('this Clicklore server');
  });
});
