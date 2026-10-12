import { msToChTime } from '../../clickhouse/client';
import type { Schema } from '../repair';
import { ToolInputError } from './types';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
export const MAX_WINDOW_HOURS = 2160;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Exact half-open time window [start, end) in ms epoch. */
export interface Window {
  start: number;
  end: number;
  /** "last 6 hours", "last 7 days", "Oct 1 – Oct 7" */
  label: string;
}

export interface WindowArgs {
  sinceHours?: number;
  from?: string;
  to?: string;
}

export const WINDOW_PROPERTIES: Record<string, Schema> = {
  sinceHours: {
    type: 'number',
    minimum: 1,
    maximum: MAX_WINDOW_HOURS,
    description: 'Window length in hours ending now (24 = last day, 168 = last week). Default 168.',
  },
  from: {
    type: 'string',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description: 'Start date YYYY-MM-DD (UTC, inclusive). Use with `to` for calendar ranges.',
  },
  to: {
    type: 'string',
    pattern: '^\\d{4}-\\d{2}-\\d{2}$',
    description: 'End date YYYY-MM-DD (UTC, inclusive).',
  },
};

export function resolveWindow(args: WindowArgs, now: number, defaultHours = 168): Window {
  if (args.from !== undefined || args.to !== undefined) {
    const from = parseDay(args.from ?? args.to ?? '');
    const to = parseDay(args.to ?? args.from ?? '');
    if (from > to) throw new ToolInputError('`from` must not be after `to`');
    const end = Math.min(to + DAY_MS, now);
    if ((end - from) / HOUR_MS > MAX_WINDOW_HOURS) {
      throw new ToolInputError(`The window cannot exceed ${MAX_WINDOW_HOURS / 24} days`);
    }
    return { start: from, end, label: `${shortDay(from)} – ${shortDay(to)}` };
  }
  const hours = args.sinceHours ?? defaultHours;
  return { start: now - hours * HOUR_MS, end: now, label: lastLabel(hours) };
}

/** The window of equal length right before `w`. */
export function previousWindow(w: Window): Window {
  return { start: 2 * w.start - w.end, end: w.start, label: 'previous period' };
}

/** Bound params for `WINDOW_SQL`. */
export function windowParams(w: Window): { start: string; end: string } {
  return { start: msToChTime(w.start), end: msToChTime(w.end) };
}

/** Exact window predicate on raw events; the `toDate` bound lets ClickHouse skip partitions. */
export const WINDOW_SQL = `toDate(ts) BETWEEN toDate({start:DateTime64(3, 'UTC')}) AND toDate({end:DateTime64(3, 'UTC')})
  AND ts >= {start:DateTime64(3, 'UTC')} AND ts < {end:DateTime64(3, 'UTC')}`;

/** Whole UTC days covering a window, for daily rollup tables. */
export function windowDays(w: Window): { from: string; to: string } {
  return { from: isoDay(w.start), to: isoDay(Math.max(w.start, w.end - 1)) };
}

function lastLabel(hours: number): string {
  if (hours % 24 === 0 && hours >= 48) return `last ${hours / 24} days`;
  if (hours === 24) return 'last 24 hours';
  return `last ${Number(hours.toFixed(1))} hour${hours === 1 ? '' : 's'}`;
}

function parseDay(value: string): number {
  const ms = DAY.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(ms)) throw new ToolInputError('Dates must be YYYY-MM-DD');
  return ms;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function shortDay(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
