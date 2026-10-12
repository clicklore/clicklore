import { describe, expect, it } from 'vitest';
import {
  delta,
  EMPTY,
  formatAgo,
  formatCompact,
  formatDateTime,
  formatDay,
  formatDuration,
  formatPercent,
  formatRelative,
} from './format';

describe('formatDuration', () => {
  it('formats each unit', () => {
    expect(formatDuration(350)).toBe('350ms');
    expect(formatDuration(4200)).toBe('4.2s');
    expect(formatDuration(42_000)).toBe('42s');
    expect(formatDuration(83_000)).toBe('1m 23s');
    expect(formatDuration(120_000)).toBe('2m');
    expect(formatDuration(5_400_000)).toBe('1h 30m');
    expect(formatDuration(7_200_000)).toBe('2h');
  });

  it('rounds before splitting units, so nothing shows 60s or 1000ms', () => {
    expect(formatDuration(999.6)).toBe('1.0s');
    expect(formatDuration(9960)).toBe('10s');
    expect(formatDuration(59_600)).toBe('1m');
    expect(formatDuration(119_600)).toBe('2m');
    expect(formatDuration(3_599_600)).toBe('1h');
    expect(formatDuration(3_599_000)).toBe('59m 59s');
  });

  it('shows the placeholder for missing values', () => {
    expect(formatDuration(null)).toBe(EMPTY);
    expect(formatDuration(undefined)).toBe(EMPTY);
    expect(formatDuration(Number.NaN)).toBe(EMPTY);
  });
});

describe('numbers', () => {
  it('formats compact counts', () => {
    expect(formatCompact(999)).toBe('999');
    expect(formatCompact(1234)).toBe('1.2K');
    expect(formatCompact(Number.POSITIVE_INFINITY)).toBe(EMPTY);
  });

  it('formats percentages', () => {
    expect(formatPercent(0.4231)).toBe('42%');
    expect(formatPercent(0.0042)).toBe('0.4%');
    expect(formatPercent(null)).toBe(EMPTY);
  });

  it('computes deltas', () => {
    expect(delta(150, 100)).toBe(0.5);
    expect(delta(0, 0)).toBe(0);
    expect(delta(5, 0)).toBeNull();
  });
});

describe('times', () => {
  const now = Date.parse('2026-10-12T12:00:00Z');

  it('formats relative times', () => {
    expect(formatRelative('2026-10-12T11:59:30Z', now)).toBe('just now');
    expect(formatRelative('2026-10-12T11:55:00Z', now)).toBe('5 min. ago');
    expect(formatRelative('2026-10-12T09:00:00Z', now)).toBe('3 hr. ago');
    expect(formatRelative('2026-10-10T12:00:00Z', now)).toBe('2 days ago');
    expect(formatRelative('2026-09-03T23:30:00Z', now, 'UTC')).toBe('Sep 3');
    expect(formatRelative(null, now)).toBe(EMPTY);
    expect(formatRelative('not a date', now)).toBe(EMPTY);
  });

  it('formats compact feed times', () => {
    expect(formatAgo('2026-10-12T11:59:58Z', now)).toBe('now');
    expect(formatAgo('2026-10-12T11:59:48Z', now)).toBe('12s ago');
    expect(formatAgo('2026-10-12T11:56:00Z', now)).toBe('4m ago');
    expect(formatAgo('2026-10-12T10:00:00Z', now)).toBe('2h ago');
    expect(formatAgo('2026-10-10T12:00:00Z', now)).toBe('2d ago');
  });

  it('formats absolute times in the requested zone', () => {
    expect(formatDateTime('2026-10-03T14:05:00Z', 'UTC')).toBe('Oct 3, 02:05 PM');
  });

  it('labels UTC days as UTC days', () => {
    expect(formatDay('2026-10-03')).toBe('Oct 3');
  });
});
