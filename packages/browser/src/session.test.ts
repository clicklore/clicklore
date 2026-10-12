import { beforeEach, describe, expect, it } from 'vitest';
import { Sessions } from './session';
import { createStore } from './storage';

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

  it('starts over after clear()', () => {
    const store = createStore('t');
    const s = new Sessions(store, 1000);
    const first = s.current(0);
    s.clear();
    expect(store.get('s')).toBeNull();
    const next = s.current(10);
    expect(next.isNew).toBe(true);
    expect(next.id).not.toBe(first.id);
  });
});
