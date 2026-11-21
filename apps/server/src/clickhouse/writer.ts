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
 * never fail a request: failures are logged and retried on later flushes, and rows that are
 * finally dropped are reported to the writer's `onDropped` callback.
 *
 * Inserts are bounded server-side (`max_execution_time`): when ClickHouse gives up, it rolls the
 * insert back, so a 503 means "not stored" and the SDK's retry does not duplicate rows. (Caveat:
 * ClickHouse writes the target table's part before it runs the materialized views, so a timeout
 * while the views run can still leave the raw rows stored.)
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
  /** ClickHouse cancels (and rolls back) an insert after this long; the client waits a bit longer */
  insertTimeoutMs: number;
  /** background tables retry failed chunks this many times before dropping them */
  maxAttempts: number;
}

/** One failed insert (or refused background write), reported once however many requests it held. */
export interface WriteFailure {
  /** rows in the failed insert */
  rows: number;
  /** requests (chunks) whose rows were in it */
  chunks: number;
  /**
   * background rows the writer will retry; the others failed for good (durable rows are failed
   * back to their requests, background rows are dropped)
   */
  retrying: number;
}

export type WriteErrorHandler = (table: string, error: unknown, failure: WriteFailure) => void;

interface Waiter {
  resolve: () => void;
  reject: (error: Error) => void;
}

/** Called with background rows that will never be stored (queue full, data error, retries exhausted). */
export type DroppedHandler<Row> = (rows: Row[]) => void;

interface Chunk<Row> {
  rows: Row[];
  /** set for durable writes */
  waiter?: Waiter;
  /** set for background writes */
  onDropped?: DroppedHandler<Row>;
  attempts: number;
}

/**
 * The HTTP client only gives up this long after ClickHouse would have: a backstop for a hung
 * connection, so the outcome of an insert is ClickHouse's own (stored, or failed and rolled back).
 */
const CLIENT_TIMEOUT_MARGIN_MS = 10_000;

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
  writeInBackground(rows: Row[], onDropped?: DroppedHandler<Row>): boolean {
    if (rows.length === 0) return true;
    if (this.queuedRows + rows.length > this.options.maxQueuedRows) {
      this.onError?.(this.table, new BackpressureError('queue full'), {
        rows: rows.length,
        chunks: 1,
        retrying: 0,
      });
      onDropped?.(rows);
      return false;
    }
    this.enqueue({ rows, attempts: 0, ...(onDropped && { onDropped }) });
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
      void this.insertGroup(group).finally(() => {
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
   * requests in the same flush still succeed. `rejectedWith` is the data error of a parent group
   * whose other half was then stored: the bad rows must be in this group, so it is split (or
   * failed, when it is a single chunk) without inserting it whole again.
   * Resolves true when every chunk of the group was stored.
   */
  private async insertGroup(group: Chunk<Row>[], rejectedWith?: unknown): Promise<boolean> {
    let error = rejectedWith;
    if (rejectedWith === undefined) {
      try {
        await this.insert(group.flatMap((c) => c.rows));
        for (const chunk of group) chunk.waiter?.resolve();
        return true;
      } catch (e) {
        error = e;
      }
    }
    if (group.length > 1 && isDataError(error)) {
      const middle = Math.ceil(group.length / 2);
      const leftStored = await this.insertGroup(group.slice(0, middle));
      await this.insertGroup(group.slice(middle), leftStored ? error : undefined);
      return false;
    }
    // One report per failed insert: during an outage every request's chunk fails the same way.
    const failure: WriteFailure = { rows: 0, chunks: group.length, retrying: 0 };
    for (const chunk of group) {
      failure.rows += chunk.rows.length;
      if (this.fail(chunk, error)) failure.retrying += chunk.rows.length;
    }
    this.onError?.(this.table, error, failure);
    return false;
  }

  /** Fails the chunk back to its request, or schedules a background retry; true when retrying. */
  private fail(chunk: Chunk<Row>, error: unknown): boolean {
    const dataError = isDataError(error);
    chunk.attempts++;
    if (chunk.waiter) {
      chunk.waiter.reject(
        dataError
          ? new InsertRejectedError('ClickHouse rejected the rows as invalid', { cause: error })
          : new StorageUnavailableError('Could not store rows', { cause: error }),
      );
      return false;
    }
    const n = chunk.rows.length;
    const retry =
      !dataError &&
      chunk.attempts < this.options.maxAttempts &&
      this.queuedRows + n <= this.options.maxQueuedRows;
    if (!retry) {
      chunk.onDropped?.(chunk.rows);
      return false;
    }
    // exponential backoff (400ms, 800ms, ... ~12s in total) rides out short ClickHouse restarts
    this.delayedRows += n;
    setTimeout(
      () => {
        this.delayedRows -= n;
        this.enqueue(chunk, true);
      },
      this.options.intervalMs * 2 ** chunk.attempts,
    ).unref();
    return true;
  }

  private async insert(rows: Row[]): Promise<void> {
    await this.ch.insert({
      table: this.table,
      values: rows,
      format: 'JSONEachRow',
      abort_signal: AbortSignal.timeout(this.options.insertTimeoutMs + CLIENT_TIMEOUT_MARGIN_MS),
      clickhouse_settings: {
        // One synchronous block per insert keeps a failed insert all-or-nothing, which the
        // per-request retry relies on (no partially written batches to duplicate).
        async_insert: 0,
        input_format_parallel_parsing: 0,
        // Server-side deadline: unlike a client-side abort, ClickHouse then fails the insert
        // instead of possibly committing it after we already answered 503.
        max_execution_time: Math.ceil(this.options.insertTimeoutMs / 1000),
      },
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

  /** Best effort, never fails the caller; `onDropped` gets the rows that will never be stored. */
  writeElements(rows: ElementDefRow[], onDropped?: DroppedHandler<ElementDefRow>): void {
    this.elements.writeInBackground(rows, onDropped);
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
