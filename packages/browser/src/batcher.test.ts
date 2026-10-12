import type { ElementDef, WireEvent } from '@clicklore/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Batcher } from './batcher';
import { RageDetector } from './capture/clicks';
import { Sessions } from './session';
import { createStore } from './storage';

const identity = { anonId: 'a', sessionId: 's', userId: undefined, groups: undefined };
const click = (el: string): WireEvent => ({ t: 'ck', ts: 1, p: '/', el });
const def = (id: string): ElementDef => ({ id, k: 'button', tag: 'button' });

describe('Batcher', () => {
  beforeEach(() => localStorage.clear());

  it('sends each element definition once per page load', () => {
    const b = new Batcher(createStore('t'));
    b.define(def('x'));
    b.push(click('x'), 1);
    const first = b.take(identity)!;
    expect(first.el).toEqual([def('x')]);
    b.define(def('x'));
    b.push(click('x'), 1);
    expect(b.take(identity)!.el).toBeUndefined();
  });

  it('rewrites routes of queued events for the late-resolved page only', () => {
    const b = new Batcher(createStore('t'));
    b.push({ t: 'pv', ts: 1, p: '/projects/:id', pa: '/projects/1' }, 1);
    b.push({ t: 'pv', ts: 2, p: '/x', pa: '/x' }, 2);
    b.rewriteRoute(1, '/projects/[id]');
    expect(b.take(identity)!.e.map((e) => e.p)).toEqual(['/projects/[id]', '/x']);
  });

  it('attaches traits once and persists retries', () => {
    const store = createStore('t');
    const b = new Batcher(store);
    b.setTraits({ plan: 'pro' });
    const batch = b.take({ ...identity, userId: 'u1' })!;
    expect(batch).toMatchObject({ u: 'u1', ut: { plan: 'pro' }, e: [] });
    expect(b.take(identity)).toBeNull();
    b.saveForRetry(batch, 1);
    expect(new Batcher(store).pendingRetries).toBe(1);
    expect(new Batcher(store).takeRetries()[0]!.batch.u).toBe('u1');
  });

  it('splits large queues into bounded batches', () => {
    const b = new Batcher(createStore('t'));
    for (let i = 0; i < 250; i++) b.push(click('x'), 1);
    expect(b.take(identity)!.e).toHaveLength(100);
    expect(b.size).toBe(150);
  });
});

describe('RageDetector', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reports one rage event per burst of ≥3 nearby clicks', () => {
    const onRage = vi.fn();
    const r = new RageDetector(onRage);
    const ref = { el: 'x' };
    r.add(0, 10, 10, ref);
    r.add(200, 12, 11, ref);
    r.add(400, 9, 14, ref);
    r.add(600, 11, 10, ref);
    vi.advanceTimersByTime(1100);
    expect(onRage).toHaveBeenCalledTimes(1);
    expect(onRage).toHaveBeenCalledWith(ref, 4);
  });

  it('ignores spread out or distant clicks', () => {
    const onRage = vi.fn();
    const r = new RageDetector(onRage);
    r.add(0, 10, 10, { el: 'a' });
    r.add(1500, 10, 10, { el: 'a' });
    r.add(1600, 200, 200, { el: 'b' });
    r.add(1700, 400, 400, { el: 'c' });
    vi.advanceTimersByTime(2000);
    expect(onRage).not.toHaveBeenCalled();
  });
});

describe('Sessions', () => {
  beforeEach(() => localStorage.clear());

  it('keeps a session alive while active and rotates after the timeout', () => {
    const s = new Sessions(createStore('t'), 1000);
    const first = s.current(0);
    expect(first.isNew).toBe(true);
    expect(s.current(500)).toEqual({ id: first.id, isNew: false });
    expect(s.current(1400)).toEqual({ id: first.id, isNew: false });
    const next = s.current(3000);
    expect(next.isNew).toBe(true);
    expect(next.id).not.toBe(first.id);
  });

  it('is shared through storage (other tabs)', () => {
    const store = createStore('t');
    const a = new Sessions(store, 1000).current(0);
    expect(new Sessions(store, 1000).current(100).id).toBe(a.id);
  });
});
