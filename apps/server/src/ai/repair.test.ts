import { describe, expect, it } from 'vitest';
import { repairArguments, type Schema, validate } from './repair';

const schema: Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['metric'],
  properties: {
    metric: { type: 'string', enum: ['events', 'clicks', 'people'] },
    sinceHours: { type: 'number', minimum: 1, maximum: 2160 },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
    route: { type: 'string', maxLength: 20 },
    eventTypes: { type: 'array', items: { type: 'string', enum: ['click', 'rage_click'] } },
    detailed: { type: 'boolean' },
  },
};

function repair(args: unknown) {
  return repairArguments(schema, typeof args === 'string' ? args : JSON.stringify(args));
}

describe('repairArguments', () => {
  it('passes valid arguments through untouched', () => {
    const args = { metric: 'clicks', sinceHours: 6, eventTypes: ['click'] };
    expect(repair(args)).toEqual({ ok: true, value: args, repairs: [] });
  });

  it('omits null optional fields', () => {
    const r = repair({ metric: 'clicks', route: null, limit: null });
    expect(r).toMatchObject({ ok: true, value: { metric: 'clicks' } });
  });

  it('parses stringified arrays and wraps bare strings', () => {
    expect(repair({ metric: 'events', eventTypes: '["rage_click","click"]' })).toMatchObject({
      ok: true,
      value: { eventTypes: ['rage_click', 'click'] },
    });
    expect(repair({ metric: 'events', eventTypes: 'rage_click' })).toMatchObject({
      ok: true,
      value: { eventTypes: ['rage_click'] },
    });
  });

  it('replaces {} with [] where an array is expected', () => {
    expect(repair({ metric: 'events', eventTypes: {} })).toMatchObject({
      ok: true,
      value: { eventTypes: [] },
    });
  });

  it('parses numeric strings and booleans, normalises enum casing', () => {
    expect(repair({ metric: 'Clicks', sinceHours: '6', limit: '10', detailed: 'true' })).toEqual({
      ok: true,
      value: { metric: 'clicks', sinceHours: 6, limit: 10, detailed: true },
      repairs: expect.arrayContaining(['normalised metric', 'parsed number sinceHours']),
    });
  });

  it('clamps out-of-range numbers, truncates strings and drops unknown keys', () => {
    expect(repair({ metric: 'events', limit: 500, route: 'x'.repeat(30), extra: 1 })).toMatchObject(
      {
        ok: true,
        value: { metric: 'events', limit: 50, route: 'x'.repeat(20) },
      },
    );
  });

  it('treats inherited names like constructor as unknown keys', () => {
    const result = repair({ metric: 'events', constructor: 5, toString: 'y' });
    expect(result).toMatchObject({ ok: true });
    expect(result.ok && Object.keys(result.value)).toEqual(['metric']);
  });

  it('decodes double-encoded arguments and accepts an empty string as {}', () => {
    expect(repair(JSON.stringify(JSON.stringify({ metric: 'people' })))).toMatchObject({
      ok: true,
      value: { metric: 'people' },
    });
    expect(repairArguments({ type: 'object', properties: {} }, '')).toMatchObject({
      ok: true,
      value: {},
    });
  });

  it('returns a readable error for unrepairable input', () => {
    const missing = repair({ sinceHours: 6 });
    expect(missing).toEqual({ ok: false, error: expect.stringContaining('metric is required') });
    const badEnum = repair({ metric: 'revenue' });
    expect(badEnum).toEqual({
      ok: false,
      error: expect.stringContaining('one of events, clicks, people'),
    });
    expect(repair('not json')).toEqual({ ok: false, error: 'Arguments must be a JSON object.' });
  });
});

describe('validate', () => {
  it('reports nested item issues with paths', () => {
    const issues = validate(schema, { metric: 'events', eventTypes: ['click', 'scroll'] });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ path: ['eventTypes', 1], kind: 'enum' });
  });
});
