import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { projects } from '../db/schema';
import { Lru } from '../lib/lru';
import { compileOrigins, type OriginMatcher } from './origins';

export interface IngestProject {
  id: number;
  allowOrigin: OriginMatcher;
}

interface Entry {
  project: IngestProject | null;
  expires: number;
}

/** Generated keys are `cl_` + 24 base62 chars; local dev keys like `cl_dev_playground` also fit. */
const KEY_FORMAT = /^cl_[0-9A-Za-z_]{8,64}$/;

export function isValidKeyFormat(key: unknown): key is string {
  return typeof key === 'string' && KEY_FORMAT.test(key);
}

export type KeyLoader = (key: string) => Promise<{ id: number; allowedOrigins: string[] } | null>;

/** Loads a project's ingest settings by public key from Postgres. */
export function postgresKeyLoader(db: Db): KeyLoader {
  return async (key) => {
    const [row] = await db
      .select({ id: projects.id, allowedOrigins: projects.allowedOrigins })
      .from(projects)
      .where(eq(projects.key, key))
      .limit(1);
    return row ?? null;
  };
}

/**
 * Resolves public ingest keys to projects with a short-lived LRU cache (including negative
 * results). Malformed keys never reach Postgres, and concurrent misses for the same key share
 * one query. A failed lookup is not cached: its callers get the error and the next call retries.
 */
export class ProjectKeyCache {
  private readonly cache: Lru<string, Entry>;
  private readonly inflight = new Map<string, Promise<IngestProject | null>>();

  constructor(
    private readonly loadKey: KeyLoader,
    private readonly ttlMs = 60_000,
    maxEntries = 10_000,
    private readonly now: () => number = Date.now,
  ) {
    this.cache = new Lru(maxEntries);
  }

  /** True when `resolve(key)` would be answered from memory. */
  isCached(key: string): boolean {
    const hit = this.cache.get(key);
    return hit !== undefined && hit.expires > this.now();
  }

  async resolve(key: string): Promise<IngestProject | null> {
    if (!isValidKeyFormat(key)) return null;
    const hit = this.cache.get(key);
    if (hit && hit.expires > this.now()) return hit.project;
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const load = this.load(key).finally(() => this.inflight.delete(key));
    this.inflight.set(key, load);
    return load;
  }

  /** Drop the cached entries for a project (after key rotation or origin changes). */
  invalidateProject(projectId: number): void {
    this.cache.deleteWhere((entry) => entry.project?.id === projectId);
  }

  private async load(key: string): Promise<IngestProject | null> {
    const row = await this.loadKey(key);
    const project = row ? { id: row.id, allowOrigin: compileOrigins(row.allowedOrigins) } : null;
    this.cache.set(key, { project, expires: this.now() + this.ttlMs });
    return project;
  }
}
