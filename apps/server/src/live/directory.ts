import type { ElementSummary } from '@clicklore/protocol/api';
import type { ClickHouseClient } from '../clickhouse/client';
import type { ElementDefRow, NormalizedBatch } from '../clickhouse/rows';
import { Lru } from '../lib/lru';
import { loadDescriptors } from '../queries/element-lookup';
import { displayName, loadTraits, parseTraits } from '../queries/traits';

const ELEMENT_CAPACITY = 20_000;
const PERSON_CAPACITY = 20_000;
/** An element id ClickHouse had no definition for is not looked up again for this long. */
const MISSING_TTL_MS = 30_000;

export interface Resolved {
  element(id: number): ElementSummary | null;
  personName(userId: string): string | null;
}

/** `{"name":"Jane"}` -> "Jane"; falls back to email; null when neither is a non-empty string. */
export function nameFromTraits(json: string): string | null {
  return displayName(parseTraits(json));
}

function summaryOf(def: ElementDefRow): ElementSummary {
  return {
    id: def.element_id.toString(36),
    kind: def.kind,
    tag: def.tag,
    label: def.label || null,
    track: def.track || null,
    component: def.component || null,
    source: def.source || null,
    selector: def.selector || null,
    href: def.href || null,
  };
}

/**
 * Element descriptors and person display names for the live stream. Fed for free by every
 * ingested batch (definitions and identify traits travel with it); anything not seen since the
 * process started is looked up in ClickHouse in one batched query per kind. Concurrent batches
 * share the lookups in flight, and ids ClickHouse doesn't know are not asked for again for 30 s.
 */
export class LiveDirectory {
  private readonly elements = new Lru<string, ElementSummary>(ELEMENT_CAPACITY);
  /** element ids without a stored definition, until when (ms) not to look them up again */
  private readonly missing = new Lru<string, number>(ELEMENT_CAPACITY);
  private readonly names = new Lru<string, string | null>(PERSON_CAPACITY);
  /** lookups in flight by `e:` / `u:` key */
  private readonly pending = new Map<string, Promise<void>>();

  constructor(
    private readonly ch: ClickHouseClient,
    private readonly now: () => number = Date.now,
  ) {}

  learn(batch: NormalizedBatch): void {
    for (const def of batch.elements) {
      const key = `${def.project_id}:${def.element_id}`;
      this.elements.set(key, summaryOf(def));
      this.missing.delete(key);
    }
    for (const person of batch.persons) {
      this.names.set(`${person.project_id}:${person.user_id}`, nameFromTraits(person.traits));
    }
  }

  async resolve(
    projectId: number,
    elementIds: Iterable<number>,
    userIds: Iterable<string>,
  ): Promise<Resolved> {
    const now = this.now();
    const waits = new Set<Promise<void>>();
    const missingElements = new Set<number>();
    for (const id of elementIds) {
      const key = `${projectId}:${id}`;
      if (id === 0 || this.elements.get(key)) continue;
      const pending = this.pending.get(`e:${key}`);
      if (pending) waits.add(pending);
      else if ((this.missing.get(key) ?? 0) <= now) missingElements.add(id);
    }
    const missingUsers = new Set<string>();
    for (const id of userIds) {
      const key = `${projectId}:${id}`;
      if (!id || this.names.get(key) !== undefined) continue;
      const pending = this.pending.get(`u:${key}`);
      if (pending) waits.add(pending);
      else missingUsers.add(id);
    }
    if (missingElements.size > 0) {
      waits.add(
        this.share(
          [...missingElements].map((id) => `e:${projectId}:${id}`),
          this.loadElements(projectId, missingElements),
        ),
      );
    }
    if (missingUsers.size > 0) {
      waits.add(
        this.share(
          [...missingUsers].map((id) => `u:${projectId}:${id}`),
          this.loadNames(projectId, missingUsers),
        ),
      );
    }
    await Promise.all(waits);
    return {
      element: (id) => (id === 0 ? null : (this.elements.get(`${projectId}:${id}`) ?? null)),
      personName: (userId) => (userId ? (this.names.get(`${projectId}:${userId}`) ?? null) : null),
    };
  }

  /** Registers `load` as the lookup in flight for `keys` until it settles. */
  private share(keys: string[], load: Promise<void>): Promise<void> {
    const shared: Promise<void> = load.finally(() => {
      for (const key of keys) if (this.pending.get(key) === shared) this.pending.delete(key);
    });
    for (const key of keys) this.pending.set(key, shared);
    return shared;
  }

  private async loadElements(projectId: number, ids: Set<number>): Promise<void> {
    const found = await loadDescriptors(this.ch, projectId, ids);
    // A missing definition may still be on its way to ClickHouse (or arrive with a later batch,
    // which `learn` picks up), so it is only remembered as missing for a short while.
    const retryAt = this.now() + MISSING_TTL_MS;
    for (const id of ids) {
      const key = `${projectId}:${id}`;
      const summary = found.get(id);
      if (summary) this.elements.set(key, summary);
      else this.missing.set(key, retryAt);
    }
  }

  private async loadNames(projectId: number, ids: Set<string>): Promise<void> {
    const traits = await loadTraits(this.ch, projectId, ids);
    // Identified users without traits are cached as "no name" so they aren't looked up again.
    for (const id of ids) {
      const found = traits.get(id);
      this.names.set(`${projectId}:${id}`, found ? displayName(found) : null);
    }
  }
}
