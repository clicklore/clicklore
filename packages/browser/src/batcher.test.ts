import { type ElementDef, LIMITS, type WireEvent } from '@clicklore/protocol';
import { describe, expect, it } from 'vitest';
import { Batcher } from './batcher';

const identity = { anonId: 'a', sessionId: 's', userId: undefined, groups: undefined };
const click = (el: string): WireEvent => ({ t: 'ck', ts: 1, p: '/', el });
const def = (id: string): ElementDef => ({ id, k: 'button', tag: 'button' });

describe('Batcher', () => {
  it('sends each element definition once per page load', () => {
    const b = new Batcher();
    b.define(def('x'));
    b.push(click('x'), 1);
    const first = b.take(identity)!;
    expect(first.el).toEqual([def('x')]);
    b.define(def('x'));
    b.push(click('x'), 1);
    expect(b.take(identity)!.el).toBeUndefined();
  });

  it('rewrites routes of queued events for the late-resolved page only', () => {
    const b = new Batcher();
    b.push({ t: 'pv', ts: 1, p: '/projects/:id', pa: '/projects/1' }, 1);
    b.push({ t: 'pv', ts: 2, p: '/x', pa: '/x' }, 2);
    b.rewriteRoute(1, '/projects/[id]');
    expect(b.take(identity)!.e.map((e) => e.p)).toEqual(['/projects/[id]', '/x']);
  });

  it('attaches traits once, and drops unsent ones on request', () => {
    const b = new Batcher();
    b.setTraits({ plan: 'pro' });
    b.setTraits({ seats: 3 });
    expect(b.take({ ...identity, userId: 'u1' })).toMatchObject({
      u: 'u1',
      ut: { plan: 'pro', seats: 3 },
      e: [],
    });
    expect(b.take(identity)).toBeNull();
    b.setTraits({ plan: 'pro' });
    b.setTraits(undefined);
    expect(b.take(identity)).toBeNull();
  });

  it('splits large queues into bounded batches', () => {
    const b = new Batcher();
    for (let i = 0; i < 250; i++) b.push(click('x'), 1);
    expect(b.take(identity)!.e).toHaveLength(100);
    expect(b.size).toBe(150);
  });

  it('caps definitions per batch and sends the rest with the next one', () => {
    const b = new Batcher();
    const total = LIMITS.maxElementDefsPerBatch + 20;
    for (let i = 0; i < total; i++) b.define(def(i.toString(36)));
    b.push(click('0'), 1);
    expect(b.take(identity)!.el).toHaveLength(LIMITS.maxElementDefsPerBatch);
    expect(b.take(identity)).toBeNull();
    b.push(click('1'), 1);
    expect(b.take(identity)!.el).toHaveLength(20);
  });

  it('gives every batch its own id', () => {
    const b = new Batcher();
    b.push(click('x'), 1);
    const first = b.take(identity)!;
    b.push(click('x'), 1);
    const second = b.take(identity)!;
    expect(first.i).toMatch(/^[0-9a-z]{8,14}$/);
    expect(second.i).not.toBe(first.i);
  });
});
