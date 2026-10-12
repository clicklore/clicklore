import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { cyrb53, LIMITS } from '@clicklore/protocol';
import type { ElementDefRow, NormalizedBatch } from '../clickhouse/rows';
import type { Writer } from '../clickhouse/writer';
import { Lru } from '../lib/lru';
import { BatchError, type IngestContext, normalizeBatch } from './normalize';

const gunzipAsync = promisify(gunzip);

/** Decompressed bodies above this are rejected (zip-bomb guard). */
const MAX_DECOMPRESSED_BYTES = 8 * LIMITS.maxBodyBytes;

export interface IngestResult {
  accepted: number;
  dropped: number;
}

export class IngestService {
  /**
   * Element definitions already queued recently (project:id:content-hash). A definition the
   * writer finally drops (queue full, ClickHouse outage) is forgotten again, so the next batch
   * that carries it queues it once more instead of the element staying blank until a restart.
   */
  private readonly storedDefs = new Lru<string, true>(50_000);
  private readonly forgetDefs = (rows: ElementDefRow[]) => {
    for (const def of rows) this.storedDefs.delete(defKey(def));
  };

  /** `onStored` runs after a batch's events are persisted (live stream fan-out); it must not throw. */
  constructor(
    private readonly writer: Writer,
    private readonly onStored?: (batch: NormalizedBatch) => void,
  ) {}

  /** Validates and normalises a batch (throws `BatchError`). */
  prepare(batch: unknown, ctx: IngestContext): NormalizedBatch {
    return normalizeBatch(batch, ctx);
  }

  /**
   * Stores a normalised batch. Only the events decide the outcome: element definitions and
   * person traits are written in the background, so a failure there can never make the SDK
   * retry (and duplicate) events that were already stored.
   * Rejects with the writer's InsertRejected / StorageUnavailable / Backpressure errors.
   */
  async store(batch: NormalizedBatch): Promise<IngestResult> {
    this.writer.writeElements(
      batch.elements.filter((def) => this.isNewDef(def)),
      this.forgetDefs,
    );
    this.writer.writePersons(batch.persons);
    await this.writer.writeEvents(batch.events);
    this.onStored?.(batch);
    return { accepted: batch.events.length, dropped: batch.dropped };
  }

  ingest(batch: unknown, ctx: IngestContext): Promise<IngestResult> {
    return this.store(this.prepare(batch, ctx));
  }

  private isNewDef(def: ElementDefRow): boolean {
    const key = defKey(def);
    if (this.storedDefs.get(key)) return false;
    this.storedDefs.set(key, true);
    return true;
  }
}

export async function decodeBody(body: Buffer, gzipped: boolean): Promise<unknown> {
  let raw = body;
  if (gzipped) {
    try {
      raw = await gunzipAsync(body, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
    } catch {
      throw new BatchError('body is not valid gzip or is too large once decompressed');
    }
  }
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new BatchError('body is not valid JSON');
  }
}

function defKey(def: ElementDefRow): string {
  const content = [
    def.kind,
    def.tag,
    def.label,
    def.track,
    def.component,
    def.source,
    def.selector,
    def.href,
  ];
  return `${def.project_id}:${def.element_id}:${cyrb53(content.join('\u0000'))}`;
}
