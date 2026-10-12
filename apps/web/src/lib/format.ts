/** Placeholder for a missing value in tables, stats and formatted output. */
export const EMPTY = '—';

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('en');

/** 1234 -> "1.2K", 999 -> "999". */
export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return EMPTY;
  return Math.abs(value) < 1000 ? integer.format(Math.round(value)) : compact.format(value);
}

export function formatInteger(value: number): string {
  return integer.format(Math.round(value));
}

/** 0.4231 -> "42%", 0.0042 -> "0.4%". */
export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return EMPTY;
  const pct = ratio * 100;
  if (pct > 0 && pct < 1) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

/**
 * 83_000 -> "1m 23s", 4200 -> "4.2s", 350 -> "350ms". Each tier rounds once to its own unit
 * before splitting, so 59_600 is "1m", not "60s".
 */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return EMPTY;
  const wholeMs = Math.round(ms);
  if (wholeMs < 1000) return `${wholeMs}ms`;
  const tenths = Math.round(ms / 100);
  if (tenths < 100) return `${(tenths / 10).toFixed(1)}s`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
  }
  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  return minutes % 60 ? `${h}h ${minutes % 60}m` : `${h}h`;
}

/**
 * Absolute times render in the browser's time zone (`LocalTime`, `Ago`). Server renders and
 * hydration use UTC so both produce the same markup; the client switches to local right after.
 */
export type TimeZone = 'local' | 'UTC';

const DATE: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
const DATE_TIME: Intl.DateTimeFormatOptions = { ...DATE, hour: '2-digit', minute: '2-digit' };
const TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit' };

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatAt(options: Intl.DateTimeFormatOptions, zone: TimeZone, t: number): string {
  const key = `${JSON.stringify(options)}|${zone}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en', zone === 'UTC' ? { ...options, timeZone: 'UTC' } : options);
    formatters.set(key, f);
  }
  return f.format(t);
}

function parse(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });

/** "just now", "5 min. ago", "3 hr. ago", "Sep 3". */
export function formatRelative(
  iso: string | null | undefined,
  now = Date.now(),
  zone: TimeZone = 'local',
): string {
  const t = parse(iso);
  if (t === null) return EMPTY;
  const diff = (t - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 7 * 86_400) return rtf.format(Math.round(diff / 86_400), 'day');
  return formatAt(DATE, zone, t);
}

/** "now", "12s ago", "4m ago", "2h ago": compact, for a constantly updating feed. */
export function formatAgo(iso: string | null | undefined, now = Date.now()): string {
  const t = parse(iso);
  if (t === null) return EMPTY;
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 5) return 'now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** "Oct 3, 02:05 PM". */
export function formatDateTime(iso: string, zone: TimeZone = 'local'): string {
  const t = parse(iso);
  return t === null ? EMPTY : formatAt(DATE_TIME, zone, t);
}

/** "Oct 3". */
export function formatDate(iso: string, zone: TimeZone = 'local'): string {
  const t = parse(iso);
  return t === null ? EMPTY : formatAt(DATE, zone, t);
}

export function formatTime(iso: string, zone: TimeZone = 'local'): string {
  const t = parse(iso);
  return t === null ? EMPTY : formatAt(TIME, zone, t);
}

/** "2026-10-03" -> "Oct 3". Days are UTC days, so they are labelled in UTC everywhere. */
export function formatDay(day: string): string {
  return formatAt(DATE, 'UTC', Date.parse(`${day}T00:00:00Z`));
}

/** Relative change between two values; null when there is no baseline. */
export function delta(value: number, previous: number): number | null {
  if (previous === 0) return value === 0 ? 0 : null;
  return (value - previous) / previous;
}
