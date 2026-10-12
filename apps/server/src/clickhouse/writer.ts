import { ClickHouseError } from '@clickhouse/client';
import type { ClickHouseClient } from './client';
import type { ElementDefRow, EventRow, PersonRow } from './rows';

/**
 * Group-commit writer.
 *
 * Requests append their rows to a shared per-table buffer and await the insert that contains
 * them, so a successful response means the rows are stored while ClickHouse sees few, large
 * inserts. Each request's rows stay a separate chunk inside the buffer: when an insert is rejected
 * for bad data, the batch is bisected so only the request(s) with offending rows fail.
 *
 * Durable tables (events) make callers wait. Background tables (element definitions, persons)
 * never fail a request: failures are logged and retried on later flushes.
 */

/** The rows of this request were rejected by ClickHouse as invalid data (-> HTTP 400). */
export class InsertRejectedError extends Error {
  override name = 'InsertRejectedError';
}

/** ClickHouse was unreachable, slow or failed for a non-data reason (-> HTTP 503, retry). */
export class StorageUnavailableError extends Error {
  override name = 'StorageUnavailableError';
}

/** Too many rows are already queued; shed load instead of buffering without bound (-> 503). */
export class BackpressureError extends Error {
  override name = 'BackpressureError';
}

export interface TableOptions {
  intervalMs: number;
  /** rows per insert */
  maxRows: number;
  /** rows buffered + in flight before new writes are refused */
  maxQueuedRows: number;
  /** concurrent inserts per table */
  maxInflight: number;
  /** abort an insert after this long (keep below the HTTP request timeout) */
  insertTimeoutMs: number;
  /** background tables retry failed chunks this many times before dropping them */
  maxAttempts: number;
}

export type WriteErrorHandler = (
  table: string,
  error: unknown,
  rows: number,
  dropped: boolean,
) => void;

interface Waiter {
  resolve: () => void;
  reject: (error: Error) => void;
}

interface Chunk<Row> {
  rows: Row[];
  /** set for durable writes */
  waiter?: Waiter;
  attempts: number;
}

/** ClickHouse error types that mean "this data is invalid", as opposed to an outage. */
const DATA_ERROR =
  /^(CANNOT_PARSE|CANNOT_READ|INCORRECT_DATA|TYPE_MISMATCH|CANNOT_CONVERT_TYPE|ARGUMENT_OUT_OF_BOUND|UNKNOWN_ELEMENT_IN_ENUM|TOO_LARGE_STRING_SIZE|VALUE_IS_OUT_OF_RANGE)/;

export function isDataError(error: unknown): boolean {
  return error instanceof ClickHouseError && DATA_ERROR.test(error.type ?? '');
}

class TableBuffer<Row> {
  private pending: Chunk<Row>[] = [];
  private pendingRows = 0;
  private inflightRows = 0;
  private inflight = 0;
  /** background rows waiting out a retry backoff */
  private delayedRows = 0;
  private timer: NodeJS.Timeout | null = null;
  private idleWaiters: Array<() => void> = [];

  constructor(
    private readonly ch: ClickHouseClient,
    readonly table: string,
    private readonly options: TableOptions,
    private readonly onError: WriteErrorHandler | undefined,
  ) {}

  get queuedRows(): number {
    return this.pendingRows + this.inflightRows + this.delayedRows;
  }

  /** Resolves once the rows are stored. Throws `BackpressureError` synchronously when full. */
  write(rows: Row[]): Promise<void> {
    if (rows.length === 0) return Promise.resolve();
    if (this.queuedRows + rows.length > this.options.maxQueuedRows) {
      throw new BackpressureError(`${this.table} write queue is full`);
    }
    return new Promise<void>((resolve, reject) => {
      this.enqueue({ rows, waiter: { resolve, reject }, attempts: 0 });
    });
  }

  /** Fire-and-forget; returns false when the queue is full and the rows were dropped. */
  writeInBackground(rows: Row[]): boolean {
    if (rows.length === 0) return true;
    if (this.queuedRows + rows.length > this.options.maxQueuedRows) {
      this.onError?.(this.table, new BackpressureError('queue full'), rows.length, true);
      return false;
    }
    this.enqueue({ rows, attempts: 0 });
    return true;
  }

  /** Inserts everything queued and resolves when idle (retries still in backoff are not awaited). */
  async flush(): Promise<void> {
    for (
      let round = 0;
      round <= this.options.maxAttempts && (this.pending.length || this.inflight);
      round++
    ) {
      this.drain();
      await this.idle();
    }
  }

  private enqueue(chunk: Chunk<Row>, front = false): void {
    if (front) this.pending.unshift(chunk);
    else this.pending.push(chunk);
    this.pendingRows += chunk.rows.length;
    if (this.pendingRows >= this.options.maxRows) this.drain();
    else this.timer ??= setTimeout(() => this.drain(), this.options.intervalMs);
  }

  private drain(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    while (this.pending.length > 0 && this.inflight < this.options.maxInflight) {
      const group = this.takeGroup();
      const rows = group.reduce((n, c) => n + c.rows.length, 0);
      this.inflight++;
      this.inflightRows += rows;
      void this.insertGroup(group, false).finally(() => {
        this.inflight--;
        this.inflightRows -= rows;
        if (this.pending.length > 0) {
          this.timer ??= setTimeout(() => this.drain(), this.options.intervalMs);
        } else if (this.inflight === 0) {
          for (const notify of this.idleWaiters.splice(0)) notify();
        }
      });
    }
  }

  /** Takes whole chunks from the front of the queue, up to `maxRows` rows (at least one chunk). */
  private takeGroup(): Chunk<Row>[] {
    const group: Chunk<Row>[] = [];
    let rows = 0;
    while (this.pending.length > 0) {
      const next = this.pending[0]!;
      if (group.length > 0 && rows + next.rows.length > this.options.maxRows) break;
      this.pending.shift();
      group.push(next);
      rows += next.rows.length;
    }
    this.pendingRows -= rows;
    return group;
  }

  /**
   * Inserts the group; on a data error, bisects to isolate the offending chunks so the other
   * requests in the same flush still succeed. `knownBad` skips re-inserting a group that just failed.
   */
  private async insertGroup(group: Chunk<Row>[], knownBad: boolean): Promise<void> {
    let error: unknown = null;
    if (!knownBad) {
      try {
        await this.insert(group.flatMap((c) => c.rows));
        for (const chunk of group) chunk.waiter?.resolve();
        return;
      } catch (e) {
        error = e;
      }
    }
    if (group.length > 1 && (knownBad || isDataError(error))) {
      const middle = Math.ceil(group.length / 2);
      await this.insertGroup(group.slice(0, middle), false);
      await this.insertGroup(group.slice(middle), false);
      return;
    }
    for (const chunk of group) this.fail(chunk, error);
  }

  private fail(chunk: Chunk<Row>, error: unknown): void {
    const dataError = isDataError(error);
    chunk.attempts++;
    if (chunk.waiter) {
      this.onError?.(this.table, error, chunk.rows.length, true);
      chunk.waiter.reject(
        dataError
          ? new InsertRejectedError('ClickHouse rejected the rows as invalid', { cause: error })
          : new StorageUnavailableError('Could not store rows', { cause: error }),
      );
      return;
    }
    const n = chunk.rows.length;
    const retry =
      !dataError &&
      chunk.attempts < this.options.maxAttempts &&
      this.queuedRows + n <= this.options.maxQueuedRows;
    this.onError?.(this.table, error, n, !retry);
    if (!retry) return;
    // exponential backoff (400ms, 800ms, ... ~12s in total) rides out short ClickHouse restarts
    this.delayedRows += n;
    setTimeout(
      () => {
        this.delayedRows -= n;
        this.enqueue(chunk, true);
      },
      this.options.intervalMs * 2 ** chunk.attempts,
    ).unref();
  }

  private async insert(rows: Row[]): Promise<void> {
    await this.ch.insert({
      table: this.table,
      values: rows,
      format: 'JSONEachRow',
      abort_signal: AbortSignal.timeout(this.options.insertTimeoutMs),
      // One synchronous block per insert keeps a failed insert all-or-nothing, which the
      // per-request retry relies on (no partially written batches to duplicate).
      clickhouse_settings: { async_insert: 0, input_format_parallel_parsing: 0 },
    });
  }

  private idle(): Promise<void> {
    if (this.inflight === 0 && this.pending.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }
}

export interface WriterOptions {
  intervalMs?: number;
  maxRows?: number;
  /** cap on queued event rows before ingest is refused with 503 */
  maxQueuedEvents?: number;
  insertTimeoutMs?: number;
  onError?: WriteErrorHandler;
}

export class Writer {
  private readonly events: TableBuffer<EventRow>;
  private readonly elements: TableBuffer<ElementDefRow>;
  private readonly persons: TableBuffer<PersonRow>;
  private errorHandler: WriteErrorHandler | undefined;

  constructor(ch: ClickHouseClient, options: WriterOptions = {}) {
    this.errorHandler = options.onError;
    const onError: WriteErrorHandler = (...args) => this.errorHandler?.(...args);
    const base: TableOptions = {
      intervalMs: options.intervalMs ?? 200,
      maxRows: options.maxRows ?? 5000,
      maxQueuedRows: options.maxQueuedEvents ?? 200_000,
      maxInflight: 4,
      insertTimeoutMs: options.insertTimeoutMs ?? 10_000,
      maxAttempts: 5,
    };
    const small = { ...base, maxQueuedRows: 50_000 };
    this.events = new TableBuffer(ch, 'events', base, onError);
    this.elements = new TableBuffer(ch, 'elements', small, onError);
    this.persons = new TableBuffer(ch, 'persons', small, onError);
  }

  /** Where write failures are reported (the app wires this to its logger). */
  setErrorHandler(handler: WriteErrorHandler): void {
    this.errorHandler = handler;
  }

  /** Durable: resolves once stored; rejects with InsertRejected/StorageUnavailable; throws Backpressure. */
  writeEvents(rows: EventRow[]): Promise<void> {
    return this.events.write(rows);
  }

  /** Best effort, never fails the caller. */
  writeElements(rows: ElementDefRow[]): void {
    this.elements.writeInBackground(rows);
  }

  /** Best effort, never fails the caller. */
  writePersons(rows: PersonRow[]): void {
    this.persons.writeInBackground(rows);
  }

  /** Flushes everything buffered (graceful shutdown, tests, seeding). */
  async flush(): Promise<void> {
    await Promise.all([this.events.flush(), this.elements.flush(), this.persons.flush()]);
  }
}
