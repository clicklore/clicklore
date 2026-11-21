import { ClickHouseError } from '@clickhouse/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorKind, PeriodicCounter, RepeatThrottle } from './log-throttle';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('RepeatThrottle', () => {
  const setup = () => {
    const summaries: Array<[string, number]> = [];
    const throttle = new RepeatThrottle((key, n) => summaries.push([key, n]), 30_000);
    return { throttle, summaries };
  };

  it('logs the first occurrence, then one summary per window while it repeats', () => {
    const { throttle, summaries } = setup();
    expect(throttle.allow('events: ECONNREFUSED')).toBe(true);
    for (let i = 0; i < 500; i++) expect(throttle.allow('events: ECONNREFUSED')).toBe(false);
    expect(summaries).toEqual([]);

    vi.advanceTimersByTime(30_000);
    expect(summaries).toEqual([['events: ECONNREFUSED', 500]]);

    // still failing: summarised again, not logged in full
    for (let i = 0; i < 7; i++) expect(throttle.allow('events: ECONNREFUSED')).toBe(false);
    vi.advanceTimersByTime(30_000);
    expect(summaries).toEqual([
      ['events: ECONNREFUSED', 500],
      ['events: ECONNREFUSED', 7],
    ]);
  });

  it('logs in full again after a quiet window, and stays silent when nothing repeated', () => {
    const { throttle, summaries } = setup();
    expect(throttle.allow('k')).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(summaries).toEqual([]);
    expect(throttle.allow('k')).toBe(true);

    throttle.allow('k');
    vi.advanceTimersByTime(30_000); // summary of 1
    vi.advanceTimersByTime(30_000); // quiet window ends the episode
    expect(summaries).toEqual([['k', 1]]);
    expect(throttle.allow('k')).toBe(true);
  });

  it('throttles keys independently', () => {
    const { throttle } = setup();
    expect(throttle.allow('events: ECONNREFUSED')).toBe(true);
    expect(throttle.allow('persons: ECONNREFUSED')).toBe(true);
    expect(throttle.allow('events: TIMEOUT_EXCEEDED')).toBe(true);
    expect(throttle.allow('events: ECONNREFUSED')).toBe(false);
  });

  it('reports pending repeats on close', () => {
    const { throttle, summaries } = setup();
    throttle.allow('k');
    throttle.allow('k');
    throttle.close();
    expect(summaries).toEqual([['k', 1]]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('PeriodicCounter', () => {
  it('reports totals once per window in which anything happened', () => {
    const reports: Array<Record<string, number>> = [];
    const counter = new PeriodicCounter((counts) => reports.push(counts), 30_000);
    for (let i = 0; i < 40; i++) counter.count('401');
    counter.count('429');
    expect(reports).toEqual([]);
    vi.advanceTimersByTime(30_000);
    expect(reports).toEqual([{ '401': 40, '429': 1 }]);

    vi.advanceTimersByTime(120_000);
    expect(reports).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);

    counter.count('403');
    counter.flush();
    expect(reports).toEqual([{ '401': 40, '429': 1 }, { '403': 1 }]);
  });
});

describe('errorKind', () => {
  it('names errors by ClickHouse type, Node code, then name', () => {
    expect(
      errorKind(new ClickHouseError({ message: 'x', code: '159', type: 'TIMEOUT_EXCEEDED' })),
    ).toBe('TIMEOUT_EXCEEDED');
    expect(errorKind(Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }))).toBe(
      'ECONNREFUSED',
    );
    expect(errorKind(new TypeError('x'))).toBe('TypeError');
    expect(errorKind('boom')).toBe('string');
  });
});
