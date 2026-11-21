import type { BucketUnit, Range, RangeBounds, SeriesBucket } from '@clicklore/protocol/api';
import { badRequest } from '../http/errors';

/** Half-open windows in ms epoch: current [start, end), previous [prevStart, start). */
export interface TimeWindow {
  prevStart: number;
  start: number;
  end: number;
}

export interface DayRange {
  /** Inclusive UTC day bounds for the legacy input queries. */
  from: string;
  to: string;
  bounds: RangeBounds;
  window: TimeWindow;
  bucket: BucketUnit;
  buckets: SeriesBucket[];
}

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
const RANGE_MS: Record<Range, number> = {
  '24h': DAY_MS,
  '7d': 7 * DAY_MS,
  '30d': 30 * DAY_MS,
  '90d': 90 * DAY_MS,
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
/** Supported explicit UTC dates, within ClickHouse Date bounds. */
const MIN_DAY = '2000-01-01';
const MAX_DAY = '2100-12-31';

export const floorBucket = (ms: number, size: number) => Math.floor(ms / size) * size;
export const ceilBucket = (ms: number, size: number) => Math.ceil(ms / size) * size;
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Strict UTC date parsing, shared by dashboard and assistant. */
export function parseUtcDay(value: unknown): number | null {
  if (typeof value !== 'string' || !DAY.test(value) || value < MIN_DAY || value > MAX_DAY) {
    return null;
  }
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && isoDay(ms) === value ? ms : null;
}

/** Presets roll back from now. Explicit dates cover whole UTC days, including the last date. */
export function parseRange(query: Record<string, unknown>, now: Date = new Date()): DayRange {
  const { range, from, to } = query;
  if (from !== undefined || to !== undefined) {
    const startDay = parseUtcDay(from);
    const endDay = parseUtcDay(to);
    if (startDay === null || endDay === null) {
      throw badRequest(
        `\`from\` and \`to\` must be valid YYYY-MM-DD dates between ${MIN_DAY} and ${MAX_DAY}`,
      );
    }
    if (startDay > endDay) throw badRequest('`from` must not be after `to`');
    const end = endDay + DAY_MS;
    if (end - startDay > MAX_DAYS * DAY_MS) {
      throw badRequest(`Range cannot exceed ${MAX_DAYS} days`);
    }
    return rangeForWindow(startDay, end);
  }

  const key = range === undefined ? '30d' : range;
  if (typeof key !== 'string' || !Object.hasOwn(RANGE_MS, key)) {
    throw badRequest('`range` must be one of 24h, 7d, 30d, 90d');
  }
  const end = now.getTime();
  const length = RANGE_MS[key as Range];
  const parsed = rangeForWindow(end - length, end, key === '24h' ? 'hour' : 'day');
  // Keep legacy input query bounds stable until those endpoints can consume bounds/window.
  const today = floorBucket(end, DAY_MS);
  return {
    ...parsed,
    from: isoDay(today - (key === '24h' ? DAY_MS : length - DAY_MS)),
    to: isoDay(today),
  };
}

export function rangeForWindow(start: number, end: number, bucket: BucketUnit = 'day'): DayRange {
  const size = bucket === 'hour' ? HOUR_MS : DAY_MS;
  const buckets: SeriesBucket[] = [];
  for (let t = floorBucket(start, size); t < end; t += size) {
    buckets.push({ start: new Date(t).toISOString(), partial: t < start || t + size > end });
  }
  return {
    from: isoDay(start),
    to: isoDay(end - 1),
    bounds: { from: new Date(start).toISOString(), to: new Date(end).toISOString() },
    window: { prevStart: start - (end - start), start, end },
    bucket,
    buckets,
  };
}

/** Fills missing buckets with zeros while retaining interval metadata at the edges. */
export function fillBuckets<T extends { start: string }>(
  buckets: SeriesBucket[],
  rows: T[],
  empty: (start: string) => T,
): Array<T & SeriesBucket> {
  const byStart = new Map(rows.map((row) => [row.start, row]));
  return buckets.map((bucket) => ({
    ...(byStart.get(bucket.start) ?? empty(bucket.start)),
    ...bucket,
  }));
}
