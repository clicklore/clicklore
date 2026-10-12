const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat('en');

/** 1234 -> "1.2K", 999 -> "999". */
export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '–';
  return Math.abs(value) < 1000 ? integer.format(Math.round(value)) : compact.format(value);
}

export function formatInteger(value: number): string {
  return integer.format(Math.round(value));
}

/** 0.4231 -> "42%", 0.0042 -> "0.4%". */
export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '–';
  const pct = ratio * 100;
  if (pct > 0 && pct < 1) return `${pct.toFixed(1)}%`;
  return `${Math.round(pct)}%`;
}

/** 83_000 -> "1m 23s", 4200 -> "4.2s", 350 -> "350ms". */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '–';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`;
  const m = Math.floor(s / 60);
  const rest = Math.round(s % 60);
  if (m < 60) return rest ? `${m}m ${rest}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'short' });
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });
const dateTime = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
const timeOnly = new Intl.DateTimeFormat('en', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** "just now", "5 min. ago", "3 hr. ago", "Sep 3". */
export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '–';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '–';
  const diff = (t - now) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return 'just now';
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 7 * 86_400) return rtf.format(Math.round(diff / 86_400), 'day');
  return shortDate.format(t);
}

export function formatDateTime(iso: string): string {
  return dateTime.format(Date.parse(iso));
}

export function formatTime(iso: string): string {
  return timeOnly.format(Date.parse(iso));
}

/** "2026-10-03" -> "Oct 3" (UTC day). */
export function formatDay(day: string): string {
  return shortDate.format(Date.parse(`${day}T00:00:00Z`));
}

/** Relative change between two values; null when there is no baseline. */
export function delta(value: number, previous: number): number | null {
  if (previous === 0) return value === 0 ? 0 : null;
  return (value - previous) / previous;
}
