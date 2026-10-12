/**
 * In-memory token buckets keyed by string (per process; fine for a single node, swap for Redis
 * when running several instances). Idle buckets are swept so memory stays bounded.
 */
export class TokenBuckets {
  private readonly buckets = new Map<string, { tokens: number; updated: number }>();
  private lastSweep = 0;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Takes `cost` tokens; returns false (and takes nothing) when the bucket is short. */
  take(key: string, cost = 1): boolean {
    const now = this.now();
    this.sweep(now);
    const tokens = this.available(key, now);
    const ok = tokens >= cost;
    this.buckets.set(key, { tokens: ok ? tokens - cost : tokens, updated: now });
    return ok;
  }

  /** Whether `take(key, cost)` would succeed, without taking anything. */
  canTake(key: string, cost = 1): boolean {
    return this.available(key, this.now()) >= cost;
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  private available(key: string, now: number): number {
    const bucket = this.buckets.get(key);
    if (!bucket) return this.capacity;
    return Math.min(
      this.capacity,
      bucket.tokens + ((now - bucket.updated) / 1000) * this.refillPerSecond,
    );
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    const fullAfterMs = (this.capacity / this.refillPerSecond) * 1000;
    for (const [key, b] of this.buckets) {
      if (now - b.updated > fullAfterMs) this.buckets.delete(key);
    }
  }
}
