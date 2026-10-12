import type { FastifyBaseLogger } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { titleFrom } from '../assistant/store';
import type { ClickHouseClient } from '../clickhouse/client';
import { buildThemes } from '../inputs/themes';
import {
  type Candidate,
  classificationPrompt,
  describedAs,
  ElementClassifier,
  parseClassification,
  rotate,
} from './classify';
import type { InsightStore, NewInsight } from './insights';
import { AiError } from './model';
import type { AiService } from './service';

const candidates: Candidate[] = [
  {
    id: 101,
    label: 'Export CSV',
    kind: 'button',
    component: 'ProjectDetail',
    source: 'src/p.tsx:1',
    routes: ['/projects/:id'],
  },
  { id: 102, label: 'Upgrade to Pro', kind: 'button', component: null, source: null, routes: [] },
];

describe('parseClassification', () => {
  it('maps items to candidates and sanitises fields', () => {
    const parsed = {
      items: [
        { i: 0, area: ' Data export ', name: 'Export CSV', intent: 'export' },
        { i: 1, area: 'Billing', name: '', intent: 'shopping' },
        { i: 7, area: 'Ghost', name: 'x', intent: 'other' },
        { i: 0, area: 'Data export', name: 'Duplicate', intent: 'export' },
        'junk',
      ],
    };
    expect(parseClassification(parsed, candidates)).toEqual([
      {
        elementId: 101,
        described: describedAs(candidates[0]!),
        area: 'Data export',
        name: 'Duplicate',
        intent: 'export',
      },
      {
        elementId: 102,
        described: describedAs(candidates[1]!),
        area: 'Billing',
        name: 'Upgrade to Pro',
        intent: 'other',
      },
    ]);
  });

  it('describes elements by what they show, not where their line is', () => {
    const c = candidates[0]!;
    expect(describedAs({ ...c, source: 'src/p.tsx:99' })).toBe(describedAs(c));
    expect(describedAs({ ...c, label: 'Export JSON' })).not.toBe(describedAs(c));
  });

  it('returns nothing for malformed output', () => {
    expect(parseClassification(null, candidates)).toEqual([]);
    expect(parseClassification({ items: 5 }, candidates)).toEqual([]);
  });

  it('builds a prompt that reuses existing areas', () => {
    const prompt = classificationPrompt(candidates, ['Billing', 'Navigation']);
    expect(prompt).toContain('reuse them when they fit');
    expect(prompt).toContain('Billing, Navigation');
    expect(prompt).toContain(
      '0. "Export CSV" button component=ProjectDetail source=src/p.tsx:1 pages=/projects/:id',
    );
  });
});

describe('buildThemes', () => {
  const values = [
    { value: 'invoice', count: 5 },
    { value: 'refund', count: 3 },
    { value: 'pricing', count: 2 },
  ];

  it('counts each value once, ignores bad indexes and sorts by size', () => {
    const parsed = {
      themes: [
        { name: 'Pricing', description: 'Plans', values: [2, 99] },
        { name: 'Billing questions', description: 'Money', values: [0, 1, 2] },
        { name: 'Empty', description: '', values: [] },
      ],
    };
    const result = buildThemes(parsed, values, 'm', new Date('2026-10-10T00:00:00Z'));
    expect(result).toEqual({
      themes: [
        {
          name: 'Billing questions',
          description: 'Money',
          count: 8,
          examples: ['invoice', 'refund'],
        },
        { name: 'Pricing', description: 'Plans', count: 2, examples: ['pricing'] },
      ],
      generatedAt: '2026-10-10T00:00:00.000Z',
      model: 'm',
    });
  });
});

describe('titleFrom', () => {
  it('cuts long questions at a word boundary', () => {
    expect(titleFrom('  Who is   jane? ')).toBe('Who is jane?');
    const long = titleFrom('word '.repeat(40));
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('ElementClassifier', () => {
  const row = (id: number) => ({
    element_id: id,
    kind: 'button',
    tag: 'button',
    label: `Button ${id}`,
    track: '',
    component: '',
    source: '',
    selector: '',
    href: '',
  });

  function setup(reply: () => Promise<unknown>) {
    const ch = {
      query: async ({ query }: { query: string }) => ({
        json: async () =>
          query.includes('FROM element_daily')
            ? [1, 2].map((id) => ({ element_id: id, routes: ['/'] }))
            : [row(1), row(2)],
      }),
    } as unknown as ClickHouseClient;
    const stored: NewInsight[] = [];
    const insights = {
      areaNames: async () => [],
      classified: async () => new Map(stored.map((s) => [s.elementId, s.described])),
      upsert: async (_p: number, _m: string, rows: NewInsight[]) => void stored.push(...rows),
    } as unknown as InsightStore;
    const complete = vi.fn(reply);
    const ai = {
      model: 'm',
      enabled: true,
      withinBudget: async () => true,
      assertWithinBudget: async () => undefined,
      complete: async () => ({ value: await complete(), costUsd: 0 }),
    } as unknown as AiService;
    const log = { info: () => undefined, warn: () => undefined } as unknown as FastifyBaseLogger;
    return { classifier: new ElementClassifier({ ai, ch, insights, log }), complete, stored };
  }

  const answer = (items: unknown[]) => async () => ({
    content: JSON.stringify({ items }),
    toolCalls: [],
    finishReason: 'stop',
    usage: { inputTokens: 1, cachedTokens: 0, outputTokens: 1 },
    ms: 1,
  });

  it('stops asking about elements the model keeps leaving out', async () => {
    const { classifier, complete, stored } = setup(answer([]));
    complete.mockImplementationOnce(
      answer([{ i: 0, area: 'Billing', name: 'Pay', intent: 'purchase' }]),
    );
    await classifier.classifyProject(1);
    expect(stored.map((s) => s.elementId)).toEqual([1]);
    await classifier.classifyProject(1);
    await classifier.classifyProject(1);
    expect(complete).toHaveBeenCalledTimes(3);
    // element 2 was missed three times: nothing left to ask
    expect(await classifier.classifyProject(1)).toBe(0);
    expect(complete).toHaveBeenCalledTimes(3);
  });

  it('does not count outages against elements', async () => {
    const { classifier, complete } = setup(async () => {
      throw new AiError('upstream', 'down');
    });
    for (let i = 0; i < 4; i++) await classifier.classifyProject(1);
    expect(complete).toHaveBeenCalledTimes(4);
  });
});

describe('rotate', () => {
  it('starts after the cursor and wraps around', () => {
    expect(rotate([1, 2, 3, 4], 2)).toEqual([3, 4, 1, 2]);
    expect(rotate([1, 2, 3], 0)).toEqual([1, 2, 3]);
    expect(rotate([1, 2, 3], 3)).toEqual([1, 2, 3]);
  });
});
