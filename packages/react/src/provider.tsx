'use client';

import {
  type ClickloreApi,
  type ClickloreConfig,
  clicklore,
  identify,
  init,
  reset,
} from '@clicklore/browser';
import { type ReactNode, useEffect, useRef } from 'react';

export interface ClickloreUser {
  id: string;
  traits?: Record<string, unknown>;
}

export interface ClickloreProviderProps extends ClickloreConfig {
  /**
   * The signed-in user. Passing `null` after a user was set calls `reset()` (logout); switching
   * straight to another user resets first, so they don't share an anonymous id or session.
   */
  user?: ClickloreUser | null;
  children?: ReactNode;
}

/**
 * Compares traits by value, so an inline `traits` object doesn't re-identify on every render.
 * Values JSON can't encode (BigInt, cycles) fall back to comparing the object reference.
 */
function traitsKey(traits: Record<string, unknown> | undefined): unknown {
  if (!traits) return '';
  try {
    return JSON.stringify(traits);
  } catch {
    return traits;
  }
}

/**
 * Initialises Clicklore once on the client and keeps the identified user in sync.
 * Config changes after the first render are ignored (initialisation is one-shot).
 */
export function ClickloreProvider({ user, children, ...config }: ClickloreProviderProps) {
  const configRef = useRef(config);

  useEffect(() => {
    init(configRef.current);
  }, []);

  const userId = user?.id ?? null;
  const traits = user?.traits;
  const key = traitsKey(traits);
  // What the SDK was last told, so StrictMode's repeated effects don't identify twice.
  const synced = useRef<{ id: string | null; key: unknown }>({ id: null, key: '' });
  // biome-ignore lint/correctness/useExhaustiveDependencies: traits are compared by value through `key`
  useEffect(() => {
    const last = synced.current;
    if (last.id === userId && last.key === key) return;
    if (last.id && last.id !== userId) reset();
    if (userId) identify(userId, traits);
    synced.current = { id: userId, key };
  }, [userId, key]);

  return children;
}

/** Stable access to the Clicklore API inside components. */
export function useClicklore(): ClickloreApi {
  return clicklore;
}
