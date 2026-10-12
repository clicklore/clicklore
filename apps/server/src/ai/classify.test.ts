import { describe, expect, it } from 'vitest';
import { titleFrom } from '../assistant/store';
import { buildThemes } from '../inputs/themes';
import { type Candidate, classificationPrompt, parseClassification } from './classify';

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
    const json = JSON.stringify({
      items: [
        { i: 0, area: ' Data export ', name: 'Export CSV', intent: 'export' },
        { i: 1, area: 'Billing', name: '', intent: 'shopping' },
        { i: 7, area: 'Ghost', name: 'x', intent: 'other' },
        { i: 0, area: 'Data export', name: 'Duplicate', intent: 'export' },
        'junk',
      ],
    });
    expect(parseClassification(json, candidates)).toEqual([
      { elementId: 101, area: 'Data export', name: 'Duplicate', intent: 'export' },
      { elementId: 102, area: 'Billing', name: 'Upgrade to Pro', intent: 'other' },
    ]);
  });

  it('returns nothing for malformed output', () => {
    expect(parseClassification('not json', candidates)).toEqual([]);
    expect(parseClassification('{"items":5}', candidates)).toEqual([]);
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
    const json = JSON.stringify({
      themes: [
        { name: 'Pricing', description: 'Plans', values: [2, 99] },
        { name: 'Billing questions', description: 'Money', values: [0, 1, 2] },
        { name: 'Empty', description: '', values: [] },
      ],
    });
    const result = buildThemes(json, values, 'm', new Date('2026-10-10T00:00:00Z'));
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
