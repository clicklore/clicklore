import type { Range } from '@clicklore/protocol/api';

export const RANGES: readonly { value: Range; label: string }[] = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: '90d', label: '90d' },
];

export const DEFAULT_RANGE: Range = '30d';

export function parseRange(value: string | string[] | undefined): Range {
  const v = Array.isArray(value) ? value[0] : value;
  return RANGES.some((r) => r.value === v) ? (v as Range) : DEFAULT_RANGE;
}

export function rangeLabel(range: Range): string {
  switch (range) {
    case '24h':
      return 'last 24 hours';
    case '7d':
      return 'last 7 days';
    case '30d':
      return 'last 30 days';
    case '90d':
      return 'last 90 days';
  }
}

/**
 * Query string carrying the range (when it isn't the default) and `extra` params to another page:
 * `rangeQuery('7d')` -> "?range=7d", `rangeQuery('30d')` -> "".
 */
export function rangeQuery(range: Range, extra?: Record<string, string>): string {
  const params = new URLSearchParams(extra);
  if (range !== DEFAULT_RANGE) params.set('range', range);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}
