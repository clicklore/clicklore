import type { ElementSummary } from '@clicklore/protocol/api';
import { type ClickHouseClient, select } from '../clickhouse/client';
import type { ElementDefRow, NormalizedBatch } from '../clickhouse/rows';
import { Lru } from '../lib/lru';
import { loadDescriptors } from '../queries/element-lookup';

const ELEMENT_CAPACITY = 20_000;
const PERSON_CAPACITY = 20_000;

export interface Resolved {
  element(id: number): ElementSummary | null;
  personName(userId: string): string | null;
}

/** `{"name":"Jane"}` -> "Jane"; falls back to email; null when neither is a non-empty string. */
export function nameFromTraits(json: string): string | null {
  try {
    const traits: unknown = JSON.parse(json);
    if (!traits || typeof traits !== 'object') return null;
    const { name, email } = traits as Record<string, unknown>;
    if (typeof name === 'string' && name.trim()) return name.trim();
    if (typeof email === 'string' && email.trim()) return email.trim();
    return null;
  } catch {
    return null;
  }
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
 * process started is looked up in ClickHouse in one batched query per kind.
 */
export class LiveDirectory {
  private readonly elements = new Lru<string, ElementSummary>(ELEMENT_CAPACITY);
  private readonly names = new Lru<string, string | null>(PERSON_CAPACITY);

  constructor(private readonly ch: ClickHouseClient) {}

  learn(batch: NormalizedBatch): void {
    for (const def of batch.elements) {
      this.elements.set(`${def.project_id}:${def.element_id}`, summaryOf(def));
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
    const missingElements = new Set<number>();
    for (const id of elementIds) {
      if (id !== 0 && !this.elements.get(`${projectId}:${id}`)) missingElements.add(id);
    }
    const missingUsers = new Set<string>();
    for (const id of userIds) {
      if (id && this.names.get(`${projectId}:${id}`) === undefined) missingUsers.add(id);
    }
    await Promise.all([
      this.loadElements(projectId, missingElements),
      this.loadNames(projectId, missingUsers),
    ]);
    return {
      element: (id) => (id === 0 ? null : (this.elements.get(`${projectId}:${id}`) ?? null)),
      personName: (userId) => (userId ? (this.names.get(`${projectId}:${userId}`) ?? null) : null),
    };
  }

  private async loadElements(projectId: number, ids: Set<number>): Promise<void> {
    if (ids.size === 0) return;
    // Not cached when missing: the definition may still be on its way to ClickHouse.
    for (const [id, summary] of await loadDescriptors(this.ch, projectId, ids)) {
      this.elements.set(`${projectId}:${id}`, summary);
    }
  }

  private async loadNames(projectId: number, ids: Set<string>): Promise<void> {
    if (ids.size === 0) return;
    const rows = await select<{ user_id: string; traits: string }>(
      this.ch,
      `SELECT user_id, argMax(traits, updated_at) AS traits
       FROM persons
       WHERE project_id = {project:UInt32} AND user_id IN {ids:Array(String)}
       GROUP BY user_id`,
      { project: projectId, ids: [...ids] },
    );
    const found = new Map(rows.map((r) => [r.user_id, nameFromTraits(r.traits)]));
    // Identified users without traits are cached as "no name" so they aren't looked up again.
    for (const id of ids) this.names.set(`${projectId}:${id}`, found.get(id) ?? null);
  }
}
