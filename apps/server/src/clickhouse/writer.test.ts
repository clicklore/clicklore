import { ClickHouseError } from '@clickhouse/client';
import { describe, expect, it } from 'vitest';
import { IngestService } from '../ingest/service';
import type { ClickHouseClient } from './client';
import type { ElementDefRow, EventRow } from './rows';
import {
  BackpressureError,
  InsertRejectedError,
  isDataError,
  StorageUnavailableError,
  type WriteFailure,
  Writer,
} from './writer';

type Row = Record<string, unknown>;

interface InsertParams {
  table: string;
  values: Row[];
  clickhouse_settings?: Record<string, unknown>;
}

/** Minimal stand-in for the ClickHouse client: records inserts and fails on demand. */
function fakeClickHouse(fail: (table: string, rows: Row[], call: number) => Error | null) {
  const inserted: Record<string, Row[]> = {};
  const params: InsertParams[] = [];
  let calls = 0;
  const ch = {
    async insert(insert: InsertParams) {
      calls++;
      params.push(insert);
      const error = fail(insert.table, insert.values, calls);
      if (error) throw error;
      inserted[insert.table] = [...(inserted[insert.table] ?? []), ...insert.values];
    },
  };
  return { ch: ch as unknown as ClickHouseClient, inserted, params, calls: () => calls };
}

const parseError = () =>
  new ClickHouseError({
    message: 'Cannot parse escape sequence',
    code: '25',
    type: 'CANNOT_PARSE_ESCAPE_SEQUENCE',
  });
const outage = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

const event = (message: string) => ({ message }) as unknown as EventRow;
const def = (id: number) => ({ element_id: id }) as unknown as ElementDefRow;

const ctx = { projectId: 1, browser: 'Chrome', os: 'macOS', device: 'desktop', country: '' };

/** A valid wire batch with one click on element `abc` and its definition. */
function batchWithDef(now: number) {
  return {
    v: 1,
    sdk: 'test',
    at: now,
    a: '5b1c3f2e-8f6a-4c1d-9e2b-1a2b3c4d5e6f',
    s: '01a12400-0000-7000-8000-00000000abcd',
    el: [{ id: 'abc', k: 'button', tag: 'button', l: 'Save' }],
    e: [{ t: 'ck', ts: now, p: '/', el: 'abc' }],
  };
}

describe('Writer', () => {
  it('classifies ClickHouse data errors', () => {
    expect(isDataError(parseError())).toBe(true);
    expect(
      isDataError(
        new ClickHouseError({
          message: 'x',
          code: '27',
          type: 'CANNOT_PARSE_INPUT_ASSERTION_FAILED',
        }),
      ),
    ).toBe(true);
    expect(
      isDataError(
        new ClickHouseError({ message: 'x', code: '241', type: 'MEMORY_LIMIT_EXCEEDED' }),
      ),
    ).toBe(false);
    expect(isDataError(outage())).toBe(false);
  });

  it('isolates a request with invalid rows; the others in the same flush still succeed', async () => {
    const fake = fakeClickHouse((_t, rows) =>
      rows.some((r) => r.message === 'BAD') ? parseError() : null,
    );
    const writer = new Writer(fake.ch, { intervalMs: 5 });
    const results = await Promise.allSettled([
      writer.writeEvents([event('a1'), event('a2')]),
      writer.writeEvents([event('b1'), event('BAD')]),
      writer.writeEvents([event('c1')]),
      writer.writeEvents([event('d1')]),
    ]);
    expect(results.map((r) => r.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
    expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(InsertRejectedError);
    expect(fake.inserted.events?.map((r) => r.message).sort()).toEqual(['a1', 'a2', 'c1', 'd1']);
    // all 4 (fails), a+b (fails), a (ok), then b is known bad without another insert, c+d (ok)
    expect(fake.calls()).toBe(4);
  });

  it('bounds inserts server-side and keeps them synchronous', async () => {
    const fake = fakeClickHouse(() => null);
    const writer = new Writer(fake.ch, { intervalMs: 1, insertTimeoutMs: 8000 });
    await writer.writeEvents([event('a')]);
    expect(fake.params[0]?.clickhouse_settings).toMatchObject({
      async_insert: 0,
      max_execution_time: 8,
    });
  });

  it('fails every waiter with StorageUnavailable on an outage, without a retry storm', async () => {
    const fake = fakeClickHouse(() => outage());
    const writer = new Writer(fake.ch, { intervalMs: 5 });
    const reports: WriteFailure[] = [];
    writer.setErrorHandler((_table, _error, failure) => reports.push(failure));
    const results = await Promise.allSettled([
      writer.writeEvents([event('a')]),
      writer.writeEvents([event('b'), event('b2')]),
      writer.writeEvents([event('c')]),
    ]);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(StorageUnavailableError);
    }
    expect(fake.calls()).toBe(1);
    // one report for the failed insert, not one per request in it
    expect(reports).toEqual([{ rows: 4, chunks: 3, retrying: 0 }]);
  });

  it('sheds load once the queue is full', async () => {
    let release: () => void = () => {};
    const blocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ch = {
      insert: () => blocked,
    } as unknown as ClickHouseClient;
    const writer = new Writer(ch, { intervalMs: 1, maxRows: 2, maxQueuedEvents: 3 });
    const first = writer.writeEvents([event('1'), event('2')]);
    expect(() => writer.writeEvents([event('3'), event('4')])).toThrow(BackpressureError);
    release();
    await first;
    await expect(writer.writeEvents([event('5')])).resolves.toBeUndefined();
  });

  it('never fails ingest for element/person writes and retries them in the background', async () => {
    const fake = fakeClickHouse((table, _rows, call) =>
      table === 'elements' && call <= 2 ? outage() : null,
    );
    const writer = new Writer(fake.ch, { intervalMs: 5 });
    const service = new IngestService(writer);
    const now = Date.now();
    const result = await service.ingest(batchWithDef(now), { ...ctx, now });
    expect(result.accepted).toBe(1);
    expect(fake.inserted.events).toHaveLength(1);
    // the failed element definition is retried with backoff and lands eventually
    await expect.poll(() => fake.inserted.elements?.length ?? 0, { timeout: 3000 }).toBe(1);
  });

  it('reports background rows it drops when the queue is full', () => {
    const ch = { insert: () => new Promise(() => undefined) } as unknown as ClickHouseClient;
    const writer = new Writer(ch, { intervalMs: 1, maxRows: 1 });
    const dropped: ElementDefRow[][] = [];
    writer.setErrorHandler(() => undefined);
    writer.writeElements(
      Array.from({ length: 50_000 }, (_, i) => def(i + 1)),
      (rows) => dropped.push(rows),
    );
    writer.writeElements([def(1), def(2)], (rows) => dropped.push(rows));
    expect(dropped).toEqual([[def(1), def(2)]]);
  });

  it('re-queues an element definition after the writer dropped it during an outage', async () => {
    let elementsDown = true;
    const fake = fakeClickHouse((table) =>
      table === 'elements' && elementsDown ? outage() : null,
    );
    const writer = new Writer(fake.ch, { intervalMs: 1 });
    let dropped = 0;
    writer.setErrorHandler((table, _error, failure) => {
      if (table === 'elements' && failure.retrying < failure.rows) dropped++;
    });
    const service = new IngestService(writer);
    const now = Date.now();

    await service.ingest(batchWithDef(now), { ...ctx, now });
    // retries with backoff, then gives up on the definition
    await expect.poll(() => dropped, { timeout: 3000 }).toBe(1);
    expect(fake.inserted.elements).toBeUndefined();

    elementsDown = false;
    await service.ingest(batchWithDef(now), { ...ctx, now });
    await writer.flush();
    expect(fake.inserted.elements).toHaveLength(1);

    // once stored, the same definition is not written again
    await service.ingest(batchWithDef(now), { ...ctx, now });
    await writer.flush();
    expect(fake.inserted.elements).toHaveLength(1);
  });
});
