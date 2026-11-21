import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RageDetector } from './clicks';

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

  it('contains a throwing timer callback and reports later bursts', () => {
    const onRage = vi.fn().mockImplementationOnce(() => {
      throw new Error('SDK failed');
    });
    const detector = new RageDetector(onRage);
    const ref = { el: 'button' };
    for (const start of [0, 2000]) {
      detector.add(start, 10, 10, ref);
      detector.add(start + 200, 10, 10, ref);
      detector.add(start + 400, 10, 10, ref);
      expect(() => vi.advanceTimersByTime(1100)).not.toThrow();
    }
    expect(onRage).toHaveBeenCalledTimes(2);
  });
});
