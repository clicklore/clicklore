/**
 * localStorage access that never throws (Safari private mode, disabled storage, quota errors)
 * and degrades to an in-memory map.
 */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export function createStore(prefix: string): KeyValueStore {
  const memory = new Map<string, string>();
  let backend: Storage | null = null;
  try {
    backend = window.localStorage;
  } catch {
    backend = null;
  }
  const k = (key: string) => `${prefix}_${key}`;
  return {
    get(key) {
      try {
        return backend ? backend.getItem(k(key)) : (memory.get(k(key)) ?? null);
      } catch {
        return memory.get(k(key)) ?? null;
      }
    },
    set(key, value) {
      memory.set(k(key), value);
      try {
        backend?.setItem(k(key), value);
      } catch {
        backend = null;
      }
    },
    remove(key) {
      memory.delete(k(key));
      try {
        backend?.removeItem(k(key));
      } catch {
        backend = null;
      }
    },
  };
}

export function readJson<T>(store: KeyValueStore, key: string): T | null {
  const raw = store.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
