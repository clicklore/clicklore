'use client';

import {
  type ClickloreConfig,
  group,
  identify,
  init,
  reset,
  setRoute,
  track,
} from '@clicklore/browser';
import { type ReactNode, useEffect, useRef } from 'react';

export interface ClickloreUser {
  id: string;
  traits?: Record<string, unknown>;
}

export interface ClickloreProviderProps extends ClickloreConfig {
  /** The signed-in user. Passing `null` after a user was set calls `reset()` (logout). */
  user?: ClickloreUser | null;
  children?: ReactNode;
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
  const traitsKey = user?.traits ? JSON.stringify(user.traits) : '';
  const previousUser = useRef<string | null>(null);
  useEffect(() => {
    if (userId) {
      identify(userId, traitsKey ? (JSON.parse(traitsKey) as Record<string, unknown>) : undefined);
    } else if (previousUser.current) {
      reset();
    }
    previousUser.current = userId;
  }, [userId, traitsKey]);

  return children;
}

const api = { track, identify, group, reset, setRoute } as const;

/** Stable access to the Clicklore API inside components. */
export function useClicklore(): typeof api {
  return api;
}
