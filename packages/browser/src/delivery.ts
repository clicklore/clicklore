import type { Batch } from '@clicklore/protocol';
import type { Batcher, Identity } from './batcher';
import { safe } from './safe';
import { type KeyValueStore, readJson } from './storage';
import type { Transport } from './transport';

const RETRY_BASE_MS = 2000;
/** The first batch of a page load goes out quickly, so the Live hint is learned early. */
const FIRST_FLUSH_MS = 1000;
/** Flush interval while someone watches the project live, and how long that lasts per hint. */
const LIVE_FLUSH_MS = 500;
const LIVE_WINDOW_MS = 60_000;

const MAX_RETRY_BYTES = 256 * 1024;
const MAX_ATTEMPTS = 6;

export type FlushMode = 'normal' | 'unload';

/** A batch waiting for a retry; persisted so it survives reloads. */
export interface StoredBatch {
  batch: Batch;
  attempts: number;
}

function isStoredBatch(value: unknown): value is StoredBatch {
  const s = value as Partial<StoredBatch> | null;
  return typeof s?.attempts === 'number' && Array.isArray(s.batch?.e);
}

/**
 * Batches waiting for a retry. All tabs of a visitor share one list, so storage (not memory) is
 * the source of truth: adding re-reads and merges, taking removes before sending. Tabs neither
 * overwrite nor double-send each other's batches; batch ids let the server drop the rare repeat.
 */
export class RetryStore {
  readonly #key: string;
  readonly #store: KeyValueStore;

  constructor(store: KeyValueStore, projectKey: string) {
    this.#store = store;
    this.#key = `q_${projectKey}`;
  }

  get size(): number {
    return this.#read().length;
  }

  add(batch: Batch, attempts: number): void {
    if (attempts >= MAX_ATTEMPTS) return;
    const list = this.#read().filter((s) => !batch.i || s.batch.i !== batch.i);
    list.push({ batch, attempts });
    this.#write(list);
  }

  /** Removes and returns the oldest batch. */
  take(): StoredBatch | undefined {
    const list = this.#read();
    const first = list.shift();
    if (first) this.#write(list);
    return first;
  }

  clear(): void {
    this.#store.remove(this.#key);
  }

  #read(): StoredBatch[] {
    const list = readJson<unknown>(this.#store, this.#key);
    return Array.isArray(list) ? list.filter(isStoredBatch) : [];
  }

  #write(list: StoredBatch[]): void {
    let json = JSON.stringify(list);
    while (json.length > MAX_RETRY_BYTES && list.length > 1) {
      list.shift();
      json = JSON.stringify(list);
    }
    if (list.length > 0) this.#store.set(this.#key, json);
    else this.clear();
  }
}

/**
 * Gets batches to the server: a flush timer (faster while someone watches live), synchronous
 * beacons on unload, and retries with backoff. Sends nothing while inactive (before consent,
 * after opt-out or shutdown).
 */
export class Delivery {
  #active = false;
  /** set on opt-out: batches failing after it must not be stored again */
  #discarded = false;
  #flushTimer: ReturnType<typeof setTimeout> | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | null = null;
  #retryAttempt = 0;
  #flushedOnce = false;
  #liveUntil = 0;
  readonly #flushNormal = safe(() => this.flush('normal'));

  readonly #batcher: Batcher;
  readonly #transport: Transport;
  readonly #retries: RetryStore;
  readonly #identity: () => Identity;
  readonly #config: { flushIntervalMs: number; flushAt: number };

  constructor(
    batcher: Batcher,
    transport: Transport,
    retries: RetryStore,
    identity: () => Identity,
    config: { flushIntervalMs: number; flushAt: number },
  ) {
    this.#batcher = batcher;
    this.#transport = transport;
    this.#retries = retries;
    this.#identity = identity;
    this.#config = config;
  }

  start(): void {
    this.#active = true;
    this.#discarded = false;
    if (this.#retries.size > 0) this.#scheduleRetry(0);
  }

  /** Stops timers; queued events and stored retries stay for a later start or page load. */
  stop(): void {
    this.#active = false;
    this.#clearFlushTimer();
    if (this.#retryTimer !== null) clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
  }

  /** Stops and drops everything not yet sent, including other page loads' retries (opt-out). */
  discard(): void {
    this.stop();
    this.#discarded = true;
    this.#batcher.clear();
    this.#retries.clear();
  }

  /** Call after queueing an event. */
  queued(): void {
    if (this.#batcher.size >= this.#config.flushAt) queueMicrotask(this.#flushNormal);
    else this.#flushTimer ??= setTimeout(this.#flushNormal, this.#flushDelay());
  }

  #flushDelay(): number {
    const { flushIntervalMs } = this.#config;
    if (Date.now() < this.#liveUntil) return Math.min(LIVE_FLUSH_MS, flushIntervalMs);
    if (!this.#flushedOnce) return Math.min(FIRST_FLUSH_MS, flushIntervalMs);
    return flushIntervalMs;
  }

  #clearFlushTimer(): void {
    if (this.#flushTimer !== null) clearTimeout(this.#flushTimer);
    this.#flushTimer = null;
  }

  flush(mode: FlushMode): void {
    this.#clearFlushTimer();
    // No session yet means no event yet: the server needs one, and the first event creates it.
    if (!this.#active || !this.#identity().sessionId) return;
    for (let batch = this.#take(); batch; batch = this.#take()) {
      if (mode === 'unload') {
        if (!this.#transport.beacon(batch)) this.#retries.add(batch, 0);
      } else {
        this.#flushedOnce = true;
        void this.#send(batch, 0).then(
          safe((ok: boolean) => {
            if (!ok) this.#scheduleRetry();
          }),
          () => undefined,
        );
      }
    }
  }

  #take(): Batch | null {
    return this.#batcher.take(this.#identity());
  }

  /** Sends one batch; false (and the batch stored for a retry) when it should be tried again. */
  async #send(batch: Batch, attempts: number): Promise<boolean> {
    const { result, live } = await this.#transport.send(batch);
    if (live) this.#liveUntil = Date.now() + LIVE_WINDOW_MS;
    if (result !== 'retry') return true;
    // Kept after a shutdown (for the next page load), not after an opt-out during the send.
    if (!this.#discarded) this.#retries.add(batch, attempts + 1);
    return false;
  }

  #scheduleRetry(delay = RETRY_BASE_MS * 2 ** Math.min(this.#retryAttempt, 5)): void {
    if (this.#retryTimer !== null || !this.#active) return;
    this.#retryTimer = setTimeout(
      safe(() => {
        this.#retryTimer = null;
        void this.#retry().catch(() => undefined);
      }),
      delay,
    );
  }

  /** Sends stored batches one by one (re-reading storage each time); stops at the first failure. */
  async #retry(): Promise<void> {
    for (let n = this.#retries.size; n > 0 && this.#active; n--) {
      const stored = this.#retries.take();
      if (!stored) break;
      if (!(await this.#send(stored.batch, stored.attempts))) {
        this.#retryAttempt++;
        this.#scheduleRetry();
        return;
      }
    }
    this.#retryAttempt = 0;
  }
}
