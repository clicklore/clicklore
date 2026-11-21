/**
 * Log volume control for failures that repeat per request (ClickHouse or Postgres down, clients
 * with a bad key): an outage must cost a few log lines, not one per request for its whole length.
 */

const DEFAULT_WINDOW_MS = 30_000;

/** A short, stable name for the kind of error, to group repeats by (`ECONNREFUSED`, `TIMEOUT_EXCEEDED`). */
export function errorKind(error: unknown): string {
  if (typeof error !== 'object' || error === null) return typeof error;
  const { type, code, name } = error as { type?: unknown; code?: unknown; name?: unknown };
  // ClickHouseError carries the server's error name in `type`; Node errors have `code`
  for (const value of [type, code, name]) if (typeof value === 'string' && value) return value;
  return 'Error';
}

/**
 * First occurrence of a key in full, then silence with a count, summarised once per window while
 * the repeats continue ("N more in the last 30s"). After a window without repeats the next
 * occurrence is logged in full again.
 */
export class RepeatThrottle {
  private readonly keys = new Map<string, { suppressed: number; timer: NodeJS.Timeout }>();

  constructor(
    /** called at the end of a window in which `suppressed` occurrences were not logged */
    private readonly onSummary: (key: string, suppressed: number, windowMs: number) => void,
    private readonly windowMs = DEFAULT_WINDOW_MS,
  ) {}

  /** Whether to log this occurrence in full; otherwise it is counted for the summary. */
  allow(key: string): boolean {
    const state = this.keys.get(key);
    if (state) {
      state.suppressed++;
      return false;
    }
    this.keys.set(key, { suppressed: 0, timer: this.schedule(key) });
    return true;
  }

  /** Emits pending summaries and stops the timers. */
  close(): void {
    for (const key of [...this.keys.keys()]) this.endWindow(key, false);
  }

  private schedule(key: string): NodeJS.Timeout {
    const timer = setTimeout(() => this.endWindow(key, true), this.windowMs);
    timer.unref();
    return timer;
  }

  private endWindow(key: string, renew: boolean): void {
    const state = this.keys.get(key);
    if (!state) return;
    clearTimeout(state.timer);
    if (state.suppressed === 0) {
      this.keys.delete(key);
      return;
    }
    this.onSummary(key, state.suppressed, this.windowMs);
    if (renew) {
      // still failing: keep summarising instead of logging the next one in full
      state.suppressed = 0;
      state.timer = this.schedule(key);
    } else {
      this.keys.delete(key);
    }
  }
}

/** Counts occurrences per key and reports the totals once per window in which any happened. */
export class PeriodicCounter {
  private counts = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly onSummary: (counts: Record<string, number>, windowMs: number) => void,
    private readonly windowMs = DEFAULT_WINDOW_MS,
  ) {}

  count(key: string): void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.windowMs);
      this.timer.unref();
    }
  }

  /** Reports what was counted so far (also on shutdown) and starts a new window. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.counts.size === 0) return;
    const counts = Object.fromEntries(this.counts);
    this.counts = new Map();
    this.onSummary(counts, this.windowMs);
  }
}
