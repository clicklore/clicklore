import { describe, expect, it } from 'vitest';
import { LoginThrottle } from '../auth/login-throttle';
import { Lru } from './lru';
import { TokenBuckets } from './token-bucket';

describe('TokenBuckets', () => {
  it('allows a burst, then refills over time', () => {
    let now = 0;
    const buckets = new TokenBuckets(3, 1, () => now);
    expect([1, 2, 3, 4].map(() => buckets.take('k'))).toEqual([true, true, true, false]);
    now += 1000;
    expect(buckets.take('k')).toBe(true);
    expect(buckets.take('k')).toBe(false);
  });

  it('keeps keys independent and supports reset', () => {
    const buckets = new TokenBuckets(1, 0.001, () => 0);
    expect(buckets.take('a')).toBe(true);
    expect(buckets.take('a')).toBe(false);
    expect(buckets.take('b')).toBe(true);
    buckets.reset('a');
    expect(buckets.take('a')).toBe(true);
  });

  it('never takes more than is available', () => {
    const buckets = new TokenBuckets(5, 1, () => 0);
    expect(buckets.take('k', 6)).toBe(false);
    expect(buckets.take('k', 5)).toBe(true);
  });
});

describe('TokenBuckets.canTake', () => {
  it('checks without consuming', () => {
    const buckets = new TokenBuckets(1, 0.001, () => 0);
    expect(buckets.canTake('k')).toBe(true);
    expect(buckets.canTake('k')).toBe(true);
    expect(buckets.take('k')).toBe(true);
    expect(buckets.canTake('k')).toBe(false);
  });
});

describe('LoginThrottle', () => {
  it('limits one email across many IPs', () => {
    const throttle = new LoginThrottle({ ip: 100, emailIp: 100, email: 5 }, () => 0);
    const results = Array.from({ length: 6 }, (_, i) => throttle.attempt('a@b.co', `10.0.0.${i}`));
    expect(results).toEqual([true, true, true, true, true, false]);
    expect(throttle.attempt('other@b.co', '10.0.0.9')).toBe(true);
  });

  it('limits one IP across many emails and refuses without charging', () => {
    const throttle = new LoginThrottle({ ip: 2, emailIp: 10, email: 10 }, () => 0);
    expect(throttle.attempt('a@b.co', '1.1.1.1')).toBe(true);
    expect(throttle.attempt('b@b.co', '1.1.1.1')).toBe(true);
    expect(throttle.attempt('c@b.co', '1.1.1.1')).toBe(false);
    // the refused attempt did not consume c@b.co's per-email budget
    expect(throttle.attempt('c@b.co', '2.2.2.2')).toBe(true);
  });

  it('clears an account after a successful login', () => {
    const throttle = new LoginThrottle({ ip: 100, emailIp: 1, email: 1 }, () => 0);
    expect(throttle.attempt('a@b.co', '1.1.1.1')).toBe(true);
    expect(throttle.attempt('a@b.co', '1.1.1.1')).toBe(false);
    throttle.succeeded('a@b.co', '1.1.1.1');
    expect(throttle.attempt('a@b.co', '1.1.1.1')).toBe(true);
  });
});

describe('Lru', () => {
  it('evicts the least recently used entry', () => {
    const lru = new Lru<string, number>(2);
    lru.set('a', 1);
    lru.set('b', 2);
    lru.get('a');
    lru.set('c', 3);
    expect(lru.has('a')).toBe(true);
    expect(lru.has('b')).toBe(false);
    expect(lru.has('c')).toBe(true);
  });

  it('deletes by predicate', () => {
    const lru = new Lru<string, number>(10);
    lru.set('a', 1);
    lru.set('b', 2);
    lru.deleteWhere((v) => v === 1);
    expect(lru.has('a')).toBe(false);
    expect(lru.size).toBe(1);
  });
});
