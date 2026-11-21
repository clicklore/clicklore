import { isUuid, uuidv7 } from './ids';
import { type KeyValueStore, readJson } from './storage';

interface SessionRecord {
  id: string;
  last: number;
}

const KEY = 's';
const WRITE_THROTTLE_MS = 5000;

/**
 * Sessions end after a period of inactivity. The record lives in localStorage so all tabs of the
 * same visitor share one session.
 */
export class Sessions {
  #record: SessionRecord | null = null;
  #lastWrite = 0;

  readonly #store: KeyValueStore;
  readonly #timeoutMs: number;

  constructor(store: KeyValueStore, timeoutMs: number) {
    this.#store = store;
    this.#timeoutMs = timeoutMs;
  }

  /** Returns the current session id, rotating it when the previous session expired. */
  current(now: number): { id: string; isNew: boolean } {
    const candidate = this.#freshest();
    if (candidate && now - candidate.last < this.#timeoutMs) {
      this.#record = candidate;
      this.#touch(now);
      return { id: candidate.id, isNew: false };
    }
    return { id: this.#start(now), isNew: true };
  }

  /**
   * Storage writes are throttled, so the in-memory record can be fresher than the stored one;
   * a different stored id means another tab rotated the session.
   */
  #freshest(): SessionRecord | null {
    const raw = readJson<SessionRecord>(this.#store, KEY);
    const stored = raw && isUuid(raw.id) && typeof raw.last === 'number' ? raw : null;
    const mem = this.#record;
    if (!stored || !mem) return stored ?? mem;
    if (stored.id === mem.id) return { id: mem.id, last: Math.max(stored.last, mem.last) };
    return stored.last >= mem.last ? stored : mem;
  }

  /** Forgets the session here and in storage (opt-out, reset): the next event starts a new one. */
  clear(): void {
    this.#record = null;
    this.#store.remove(KEY);
  }

  #start(now: number): string {
    this.#record = { id: uuidv7(now), last: now };
    this.#write();
    return this.#record.id;
  }

  #touch(now: number): void {
    if (!this.#record) return;
    this.#record.last = now;
    if (now - this.#lastWrite >= WRITE_THROTTLE_MS) this.#write();
  }

  #write(): void {
    if (!this.#record) return;
    this.#lastWrite = this.#record.last;
    this.#store.set(KEY, JSON.stringify(this.#record));
  }
}
