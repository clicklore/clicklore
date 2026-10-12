import type { Range } from '@clicklore/protocol/api';
import { badRequest } from '../http/errors';

/**
 * A query range in two resolutions:
 * - whole UTC days (`from`..`to`, `days`) for charts read from daily rollups;
 * - an exact time window (`window`) for KPIs, so "last 7d" compares [now-7d, now) with
 *   [now-14d, now-7d) instead of a partial today against full days.
 */
export interface DayRange {
  from: string;
  to: string;
  days: string[];
  window: TimeWindow;
}

/** Half-open windows in ms epoch: current [start, end), previous [prevStart, start). */
export interface TimeWindow {
  prevStart: number;
  start: number;
  end: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const RANGE_MS: Record<Range, number> = {
  '24h': DAY_MS,
  '7d': 7 * DAY_MS,
  '30d': 30 * DAY_MS,
  '90d': 90 * DAY_MS,
};
/** Calendar days charted for each preset (ending today); 24h touches yesterday and today. */
const RANGE_CHART_DAYS: Record<Range, number> = { '24h': 2, '7d': 7, '30d': 30, '90d': 90 };
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
/** Explicit dates must fall in a sane window (ClickHouse `Date` covers 1970-2149). */
const MIN_DAY = '2000-01-01';
const MAX_DAY = '2100-12-31';

/** Default is `30d`. */
export function parseRange(query: Record<string, unknown>, now: Date = new Date()): DayRange {
  const { range, from, to } = query;
  if (from !== undefined || to !== undefined) return explicitRange(from, to);
  const key = range === undefined ? '30d' : range;
  if (typeof key !== 'string' || !Object.hasOwn(RANGE_MS, key)) {
    throw badRequest('`range` must be one of 24h, 7d, 30d, 90d');
  }
  const length = RANGE_MS[key as Range];
  const end = now.getTime();
  const start = end - length;
  const today = startOfUtcDay(end);
  return {
    ...dayList(today - (RANGE_CHART_DAYS[key as Range] - 1) * DAY_MS, today),
    window: { prevStart: start - length, start, end },
  };
}

function explicitRange(from: unknown, to: unknown): DayRange {
  const startDay = parseDay(from, 'from');
  const endDay = parseDay(to, 'to');
  if (startDay > endDay) throw badRequest('`from` must not be after `to`');
  if ((endDay - startDay) / DAY_MS + 1 > MAX_DAYS) {
    throw badRequest(`Range cannot exceed ${MAX_DAYS} days`);
  }
  const end = endDay + DAY_MS;
  return {
    ...dayList(startDay, endDay),
    window: { prevStart: startDay - (end - startDay), start: startDay, end },
  };
}

/** Strict YYYY-MM-DD within [MIN_DAY, MAX_DAY]; rejects impossible dates like 2026-02-31. */
function parseDay(value: unknown, name: string): number {
  if (typeof value !== 'string' || !DAY.test(value)) {
    throw badRequest('`from` and `to` must both be YYYY-MM-DD');
  }
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms) || toDay(ms) !== value) throw badRequest(`\`${name}\` is not a valid date`);
  if (value < MIN_DAY || value > MAX_DAY) {
    throw badRequest(`\`${name}\` must be between ${MIN_DAY} and ${MAX_DAY}`);
  }
  return ms;
}

function dayList(startMs: number, endMs: number): Pick<DayRange, 'from' | 'to' | 'days'> {
  const days: string[] = [];
  for (let t = startMs; t <= endMs; t += DAY_MS) days.push(toDay(t));
  return { from: toDay(startMs), to: toDay(endMs), days };
}

function startOfUtcDay(ms: number): number {
  return ms - (((ms % DAY_MS) + DAY_MS) % DAY_MS);
}

function toDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Fills missing days with zeros, preserving `days` order. */
export function fillDays<T extends { day: string }>(
  days: string[],
  rows: T[],
  empty: (day: string) => T,
): T[] {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  return days.map((day) => byDay.get(day) ?? empty(day));
}
