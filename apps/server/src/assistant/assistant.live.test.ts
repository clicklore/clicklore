import type { AssistantMessage, AssistantToolStep } from '@clicklore/protocol/api';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, closeServices, createServices, type Services } from '../app';
import { loadConfig } from '../config';

/**
 * Real questions against the seeded Playground project (id 1) through the HTTP SSE endpoint and
 * the real model. Opt-in (costs a few cents of tokens):
 *   CLICKLORE_LIVE_AI=1 npx vitest run src/assistant/assistant.live.test.ts
 * Needs `pnpm infra:up`, `pnpm --filter @clicklore/server seed -- --events` and a Fireworks key.
 */

const config = { ...loadConfig(), logLevel: 'silent' as const };
const enabled = process.env.CLICKLORE_LIVE_AI === '1' && config.ai.apiKey !== undefined;

const QUESTIONS = [
  'What are the most active users on /projects/:id in the last 6 hours?',
  'Which features are unused?',
  'Where do people rage-click?',
  'What changed vs last week?',
  'Who is jane and what did she do?',
];

interface Answer {
  steps: AssistantToolStep[];
  message: AssistantMessage | null;
  error: string | null;
  ms: number;
}

function parseSse(body: string): Answer & { firstDeltaMs: number } {
  const steps: AssistantToolStep[] = [];
  let message: AssistantMessage | null = null;
  let error: string | null = null;
  for (const block of body.split('\n\n')) {
    const event = /^event: (\w+)/m.exec(block)?.[1];
    const data = /^data: (.*)$/m.exec(block)?.[1];
    if (!event || !data) continue;
    const payload = JSON.parse(data) as Record<string, unknown>;
    if (event === 'step') steps.push(payload.step as AssistantToolStep);
    if (event === 'done') message = payload.message as AssistantMessage;
    if (event === 'error') error = String((payload as { message?: string }).message);
  }
  return { steps, message, error, ms: 0, firstDeltaMs: 0 };
}

describe.skipIf(!enabled)('assistant (live model)', () => {
  let services: Services;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let cookie = '';

  beforeAll(async () => {
    services = createServices(config);
    app = await buildApp(config, services);
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json', origin: config.webOrigin },
      payload: { email: 'demo@clicklore.dev', password: 'clicklore-demo' },
    });
    expect(login.statusCode).toBe(200);
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
  });

  afterAll(async () => {
    await app?.close();
    if (services) await closeServices(services);
  });

  it('answers real questions from tool results', { timeout: 180_000 }, async () => {
    let totalCost = 0;
    for (const question of QUESTIONS) {
      const started = performance.now();
      const res = await app.inject({
        method: 'POST',
        url: '/api/projects/1/assistant/ask',
        headers: { cookie, 'content-type': 'application/json', origin: config.webOrigin },
        payload: { message: question },
      });
      const answer = parseSse(res.body);
      const ms = Math.round(performance.now() - started);
      expect(answer.error).toBeNull();
      expect(answer.message?.content.length ?? 0).toBeGreaterThan(20);
      expect(answer.steps.length).toBeGreaterThan(0);
      totalCost += answer.message?.usage?.costUsd ?? 0;
      console.log(
        [
          `\n### ${question}`,
          `tools: ${answer.steps.map((s) => `${s.name}${s.ok ? '' : ' (failed)'} — ${s.label}`).join(' | ')}`,
          `time ${ms} ms · tokens in ${answer.message?.usage?.inputTokens} out ${answer.message?.usage?.outputTokens} · $${answer.message?.usage?.costUsd.toFixed(5)}`,
          answer.message?.content ?? '',
        ].join('\n'),
      );
    }
    console.log(`\nTotal cost: $${totalCost.toFixed(5)}`);
  });
});
