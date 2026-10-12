import { describe, expect, it } from 'vitest';
import { RecentBatches } from './recent-batches';

function deferred() {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('RecentBatches', () => {
  it('stores a batch once and answers repeats as duplicates', async () => {
    const recent = new RecentBatches();
    let stored = 0;
    const store = async () => {
      stored++;
    };
    expect(await recent.run(1, 'batch0001', store)).toBe(true);
    expect(await recent.run(1, 'batch0001', store)).toBe(false);
    // the same id in another project is a different batch
    expect(await recent.run(2, 'batch0001', store)).toBe(true);
    expect(stored).toBe(2);
  });

  it('does not remember a failed attempt, so the retry is stored', async () => {
    const recent = new RecentBatches();
    await expect(
      recent.run(1, 'batch0001', async () => {
        throw new Error('clickhouse down');
      }),
    ).rejects.toThrow('clickhouse down');
    expect(recent.has(1, 'batch0001')).toBe(false);
    expect(await recent.run(1, 'batch0001', async () => undefined)).toBe(true);
  });

  it('makes a retry wait for the attempt in flight', async () => {
    const recent = new RecentBatches();
    const first = deferred();
    let calls = 0;
    const a = recent.run(1, 'batch0001', () => {
      calls++;
      return first.promise;
    });
    const b = recent.run(1, 'batch0001', async () => {
      calls++;
    });
    first.resolve();
    expect(await a).toBe(true);
    expect(await b).toBe(false);
    expect(calls).toBe(1);
  });

  it('lets one waiting retry run when the attempt in flight fails', async () => {
    const recent = new RecentBatches();
    const first = deferred();
    let retries = 0;
    const retry = async () => {
      retries++;
    };
    const a = recent.run(1, 'batch0001', () => first.promise);
    const b = recent.run(1, 'batch0001', retry);
    const c = recent.run(1, 'batch0001', retry);
    first.reject(new Error('timeout'));
    await expect(a).rejects.toThrow('timeout');
    expect([await b, await c].sort()).toEqual([false, true]);
    expect(retries).toBe(1);
  });

  it('forgets ids after the TTL', async () => {
    let now = 0;
    const recent = new RecentBatches(1000, 100, 1000, () => now);
    await recent.run(1, 'batch0001', async () => undefined);
    now = 999;
    expect(recent.has(1, 'batch0001')).toBe(true);
    now = 1000;
    expect(recent.has(1, 'batch0001')).toBe(false);
    // expired ids are swept when the project stores again
    await recent.run(1, 'batch0002', async () => undefined);
    expect(recent.size).toBe(1);
  });

  it('bounds ids per project and in total, evicting the least recently active first', async () => {
    const recent = new RecentBatches(60_000, 3, 5);
    const store = async () => undefined;
    for (let i = 0; i < 5; i++) await recent.run(1, `p1batch${i}x`, store);
    expect(recent.size).toBe(3);
    expect(recent.has(1, 'p1batch1x')).toBe(false);
    expect(recent.has(1, 'p1batch4x')).toBe(true);

    for (let i = 0; i < 3; i++) await recent.run(2, `p2batch${i}x`, store);
    expect(recent.size).toBe(5);
    // project 1 was active least recently, so it gives up its oldest id
    expect(recent.has(1, 'p1batch2x')).toBe(false);
    expect(recent.has(1, 'p1batch3x')).toBe(true);
    expect(recent.has(2, 'p2batch0x')).toBe(true);
  });
});
