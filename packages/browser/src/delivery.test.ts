import type { Batch } from '@clicklore/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Batcher } from './batcher';
import { Delivery, RetryStore } from './delivery';
import { createStore } from './storage';
import type { SendResult, Transport } from './transport';

const identity = { anonId: 'a', sessionId: 's', userId: undefined, groups: undefined };
const batch = (i: string): Batch => ({ v: 1, i, sdk: 'web/test', at: 0, a: 'a', s: 's', e: [] });
const projectKey = 'cl_test';
const queueKey = `q_${projectKey}`;

describe('RetryStore', () => {
  beforeEach(() => localStorage.clear());

  it('is shared by tabs: no tab overwrites or re-sends what another stored', () => {
    const store = createStore('t');
    const tabA = new RetryStore(store, projectKey);
    const tabB = new RetryStore(store, projectKey);
    tabA.add(batch('a1'), 1);
    tabB.add(batch('b1'), 1);
    expect(tabA.size).toBe(2);
    expect(tabA.take()?.batch.i).toBe('a1');
    expect(tabB.take()?.batch.i).toBe('b1');
    expect(tabA.take()).toBeUndefined();
    expect(store.get(queueKey)).toBeNull();
  });

  it('keeps one copy per batch id and gives up after repeated failures', () => {
    const retries = new RetryStore(createStore('t'), projectKey);
    retries.add(batch('x'), 1);
    retries.add(batch('x'), 2);
    expect(retries.size).toBe(1);
    expect(retries.take()?.attempts).toBe(2);
    retries.add(batch('y'), 6);
    expect(retries.size).toBe(0);
  });

  it('ignores whatever else is found in storage', () => {
    const store = createStore('t');
    const retries = new RetryStore(store, projectKey);
    store.set(queueKey, '{"not":"a list"}');
    expect(retries.size).toBe(0);
    store.set(
      queueKey,
      JSON.stringify([null, 5, { attempts: 1 }, { batch: batch('ok'), attempts: 1 }]),
    );
    expect(retries.take()?.batch.i).toBe('ok');
    store.set(queueKey, '{broken');
    expect(retries.size).toBe(0);
  });
});

describe('Delivery', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  function setup(results: SendResult[]) {
    const sent: Batch[] = [];
    const transport: Transport = {
      send: async (b) => {
        sent.push(b);
        return { result: results.shift() ?? 'ok', live: false };
      },
      beacon: () => true,
    };
    const batcher = new Batcher();
    const retries = new RetryStore(createStore('t'), projectKey);
    const delivery = new Delivery(batcher, transport, retries, () => identity, {
      flushIntervalMs: 5000,
      flushAt: 50,
    });
    delivery.start();
    batcher.push({ t: 'ck', ts: 1, p: '/', el: 'x' }, 1);
    return { delivery, retries, sent };
  }

  it('retries a failed batch with the same id', async () => {
    const { delivery, sent } = setup(['retry', 'ok']);
    delivery.flush('normal');
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.i).toBe(sent[0]!.i);
  });

  it('keeps a batch that fails during shutdown for the next page load', async () => {
    const { delivery, retries } = setup(['retry']);
    delivery.flush('normal');
    delivery.stop();
    await vi.runAllTimersAsync();
    expect(retries.size).toBe(1);
  });

  it('does not store a batch that fails after it was discarded (opt-out)', async () => {
    const { delivery, retries, sent } = setup(['retry']);
    delivery.flush('normal');
    delivery.discard();
    await vi.runAllTimersAsync();
    expect(sent).toHaveLength(1);
    expect(retries.size).toBe(0);
  });
});
