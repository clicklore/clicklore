/** Keep synchronous SDK failures out of callbacks owned by the host app or browser. */
export function safe<Args extends unknown[], Result>(fn: (...args: Args) => Result) {
  return (...args: Args): Result | undefined => {
    try {
      return fn(...args);
    } catch {
      return undefined;
    }
  };
}

/** Restore a patch only if no other code has wrapped it since. */
export function patch<T, K extends keyof T>(target: T, key: K, wrap: (original: T[K]) => T[K]) {
  const original = target[key];
  const patched = wrap(original);
  safe(() => (target[key] = patched))();
  return safe(() => {
    if (target[key] === patched) target[key] = original;
  });
}
