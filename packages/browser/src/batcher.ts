import {
  type Batch,
  type ElementDef,
  LIMITS,
  PROTOCOL_VERSION,
  type Scalar,
  type WireEvent,
} from '@clicklore/protocol';
import { SDK_VERSION } from './config';
import { randomId } from './ids';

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

const MAX_EVENTS_PER_BATCH = 100;

/**
 * Holds events until they are flushed. Element definitions ride along with the first batch that
 * needs them (once per page load), user traits with the batch after `identify()`.
 */
export class Batcher {
  private queue: Queued[] = [];
  private defs = new Map<string, ElementDef>();
  private sentDefs = new Set<string>();
  private traits: Record<string, Scalar> | undefined;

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

  /** Traits ride with the next batch; `undefined` drops unsent ones (the user changed). */
  setTraits(traits: Record<string, Scalar> | undefined): void {
    this.traits = traits && { ...this.traits, ...traits };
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

  /**
   * Drains up to one batch worth of events. Definitions are capped too (the server rejects more);
   * the rest ride with the next batch.
   */
  take(identity: Identity): Batch | null {
    if (this.queue.length === 0 && !this.traits) return null;
    const events = this.queue.splice(0, MAX_EVENTS_PER_BATCH).map((q) => q.event);
    const batch: Batch = {
      v: PROTOCOL_VERSION,
      // Kept across retries and beacons, so the server can drop a batch it already stored.
      i: randomId(),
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
      batch.el = [...this.defs.values()].slice(0, LIMITS.maxElementDefsPerBatch);
      for (const def of batch.el) {
        this.sentDefs.add(def.id);
        this.defs.delete(def.id);
      }
    }
    return batch;
  }
}
