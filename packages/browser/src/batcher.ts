import {
  type Batch,
  type ElementDef,
  PROTOCOL_VERSION,
  type Scalar,
  type WireEvent,
} from '@clicklore/protocol';
import { SDK_VERSION } from './config';
import { type KeyValueStore, readJson } from './storage';

export interface Identity {
  anonId: string;
  sessionId: string;
  userId: string | undefined;
  groups: Record<string, string> | undefined;
}

interface Queued {
  event: WireEvent;
  page: number;
}

/** A batch waiting for a retry; persisted so it survives reloads. */
interface StoredBatch {
  batch: Batch;
  attempts: number;
}

const MAX_EVENTS_PER_BATCH = 100;
const MAX_RETRY_BYTES = 256 * 1024;
const MAX_ATTEMPTS = 6;
const RETRY_KEY = 'q';

/**
 * Holds events until they are flushed. Element definitions ride along with the first batch that
 * needs them (once per page load), user traits with the batch after `identify()`.
 */
export class Batcher {
  private queue: Queued[] = [];
  private defs = new Map<string, ElementDef>();
  private sentDefs = new Set<string>();
  private traits: Record<string, Scalar> | undefined;
  private retries: StoredBatch[];

  constructor(private readonly store: KeyValueStore) {
    this.retries = readJson<StoredBatch[]>(store, RETRY_KEY) ?? [];
  }

  get size(): number {
    return this.queue.length;
  }

  push(event: WireEvent, page: number): void {
    this.queue.push({ event, page });
  }

  /** Registers a definition unless it was already sent during this page load. */
  define(def: ElementDef): void {
    if (!this.sentDefs.has(def.id)) this.defs.set(def.id, def);
  }

  setTraits(traits: Record<string, Scalar>): void {
    this.traits = { ...this.traits, ...traits };
  }

  /** Late route resolution: adapters report the router's template shortly after navigation. */
  rewriteRoute(page: number, route: string): void {
    for (const q of this.queue) if (q.page === page) q.event.p = route;
  }

  clear(): void {
    this.queue = [];
    this.defs.clear();
    this.traits = undefined;
  }

  /** Drains up to one batch worth of events. */
  take(identity: Identity): Batch | null {
    if (this.queue.length === 0 && !this.traits) return null;
    const events = this.queue.splice(0, MAX_EVENTS_PER_BATCH).map((q) => q.event);
    const batch: Batch = {
      v: PROTOCOL_VERSION,
      sdk: `web/${SDK_VERSION}`,
      at: 0,
      a: identity.anonId,
      s: identity.sessionId,
      e: events,
    };
    if (identity.userId) batch.u = identity.userId;
    if (identity.groups && Object.keys(identity.groups).length > 0) batch.g = identity.groups;
    if (this.traits) {
      batch.ut = this.traits;
      this.traits = undefined;
    }
    if (this.defs.size > 0) {
      batch.el = [...this.defs.values()];
      for (const id of this.defs.keys()) this.sentDefs.add(id);
      this.defs.clear();
    }
    return batch;
  }

  // ------------------------------------------------------------ retries

  get pendingRetries(): number {
    return this.retries.length;
  }

  saveForRetry(batch: Batch, attempts: number): void {
    if (attempts >= MAX_ATTEMPTS) return;
    this.retries.push({ batch, attempts });
    this.persistRetries();
  }

  takeRetries(): StoredBatch[] {
    const out = this.retries;
    this.retries = [];
    this.persistRetries();
    return out;
  }

  private persistRetries(): void {
    if (this.retries.length === 0) {
      this.store.remove(RETRY_KEY);
      return;
    }
    let json = JSON.stringify(this.retries);
    while (json.length > MAX_RETRY_BYTES && this.retries.length > 1) {
      this.retries.shift();
      json = JSON.stringify(this.retries);
    }
    this.store.set(RETRY_KEY, json);
  }
}
