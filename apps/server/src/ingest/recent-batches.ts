/**
 * Ids (`Batch.i`) of batches stored recently, per project, so a retry of a batch that was in fact
 * stored (the 204 got lost, or the SDK gave up waiting) is answered 204 without writing its events
 * a second time.
 *
 * Memory is bounded three ways: entries expire after `ttlMs`, a project keeps at most
 * `maxPerProject` ids, and all projects together at most `maxTotal` (the least recently active
 * project gives up its oldest ids first). Under heavy load the effective window shrinks, which
 * still covers the retries that matter: the SDK's own, seconds to minutes apart.
 *
 * In-process like the live hub: with several instances, a retry routed to another instance is
 * stored again.
 */
export class RecentBatches {
  /** project -> batch id -> stored at (ms); both maps iterate oldest (least recently used) first */
  private readonly projects = new Map<number, Map<string, number>>();
  private readonly inflight = new Map<string, Promise<void>>();
  private total = 0;

  constructor(
    private readonly ttlMs = 10 * 60_000,
    private readonly maxPerProject = 50_000,
    private readonly maxTotal = 200_000,
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.total;
  }

  /** Whether the batch was stored within the TTL. */
  has(projectId: number, batchId: string): boolean {
    const storedAt = this.projects.get(projectId)?.get(batchId);
    return storedAt !== undefined && this.now() - storedAt < this.ttlMs;
  }

  /**
   * Runs `store` unless the batch was already stored. A retry that arrives while an earlier
   * attempt is still running waits for it: it is a duplicate if that attempt succeeds, and runs
   * itself if it fails. Resolves true when this call stored the batch, false for a duplicate;
   * rejects with `store`'s error (the batch is then not remembered, so the next retry runs).
   */
  async run(projectId: number, batchId: string, store: () => Promise<void>): Promise<boolean> {
    const key = `${projectId}:${batchId}`;
    for (;;) {
      if (this.has(projectId, batchId)) return false;
      const pending = this.inflight.get(key);
      if (!pending) break;
      await pending.catch(() => undefined);
    }
    const attempt = store();
    this.inflight.set(key, attempt);
    try {
      await attempt;
    } finally {
      this.inflight.delete(key);
    }
    this.remember(projectId, batchId);
    return true;
  }

  private remember(projectId: number, batchId: string): void {
    const now = this.now();
    const ids = this.projects.get(projectId) ?? new Map<string, number>();
    this.expire(ids, now);
    if (ids.delete(batchId)) this.total--;
    ids.set(batchId, now);
    this.total++;
    if (ids.size > this.maxPerProject) this.dropOldest(ids);
    // re-inserted as the most recently active project
    this.projects.delete(projectId);
    this.projects.set(projectId, ids);

    // Sweep the least recently active project too, so idle projects don't keep expired ids.
    const [idleId, idle] = this.oldestProject() ?? [];
    if (idle && idleId !== projectId) {
      this.expire(idle, now);
      if (idle.size === 0) this.projects.delete(idleId!);
    }
    while (this.total > this.maxTotal) {
      const [oldestId, oldest] = this.oldestProject() ?? [];
      if (!oldest) break;
      this.dropOldest(oldest);
      if (oldest.size === 0) this.projects.delete(oldestId!);
    }
  }

  private oldestProject(): [number, Map<string, number>] | undefined {
    return this.projects.entries().next().value;
  }

  /** Ids are inserted in time order, so the expired ones are at the front. */
  private expire(ids: Map<string, number>, now: number): void {
    for (const [id, storedAt] of ids) {
      if (now - storedAt < this.ttlMs) break;
      ids.delete(id);
      this.total--;
    }
  }

  private dropOldest(ids: Map<string, number>): void {
    const oldest = ids.keys().next();
    if (oldest.done) return;
    ids.delete(oldest.value);
    this.total--;
  }
}
