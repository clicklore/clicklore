import { ClickHouseError } from '@clickhouse/client';
import { describe, expect, it } from 'vitest';
import { IngestService } from '../ingest/service';
import type { ClickHouseClient } from './client';
import type { EventRow } from './rows';
import {
  BackpressureError,
  InsertRejectedError,
  isDataError,
  StorageUnavailableError,
  Writer,
} from './writer';

type Row = Record<string, unknown>;

/** Minimal stand-in for the ClickHouse client: records inserts and fails on demand. */
function fakeClickHouse(fail: (table: string, rows: Row[], call: number) => Error | null) {
  const inserted: Record<string, Row[]> = {};
  let calls = 0;
  const ch = {
    async insert({ table, values }: { table: string; values: Row[] }) {
      calls++;
      const error = fail(table, values, calls);
      if (error) throw error;
      inserted[table] = [...(inserted[table] ?? []), ...values];
    },
  };
  return { ch: ch as unknown as ClickHouseClient, inserted, calls: () => calls };
}

const parseError = () =>
  new ClickHouseError({
    message: 'Cannot parse escape sequence',
    code: '25',
    type: 'CANNOT_PARSE_ESCAPE_SEQUENCE',
  });
const outage = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

const event = (message: string) => ({ message }) as unknown as EventRow;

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
  });

  it('fails every waiter with StorageUnavailable on an outage, without a retry storm', async () => {
    const fake = fakeClickHouse(() => outage());
    const writer = new Writer(fake.ch, { intervalMs: 5 });
    const results = await Promise.allSettled([
      writer.writeEvents([event('a')]),
      writer.writeEvents([event('b')]),
      writer.writeEvents([event('c')]),
    ]);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(StorageUnavailableError);
    }
    expect(fake.calls()).toBe(1);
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
    const result = await service.ingest(
      {
        v: 1,
        sdk: 'test',
        at: now,
        a: '5b1c3f2e-8f6a-4c1d-9e2b-1a2b3c4d5e6f',
        s: '01a12400-0000-7000-8000-00000000abcd',
        el: [{ id: 'abc', k: 'button', tag: 'button', l: 'Save' }],
        e: [{ t: 'ck', ts: now, p: '/', el: 'abc' }],
      },
      { projectId: 1, browser: 'Chrome', os: 'macOS', device: 'desktop', country: '', now },
    );
    expect(result.accepted).toBe(1);
    expect(fake.inserted.events).toHaveLength(1);
    // the failed element definition is retried with backoff and lands eventually
    await expect.poll(() => fake.inserted.elements?.length ?? 0, { timeout: 3000 }).toBe(1);
  });
});
