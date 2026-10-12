'use client';

import type { LiveEvent, LivePresence, LiveSnapshot } from '@clicklore/protocol/api';
import { useCallback, useEffect, useReducer, useState } from 'react';

export type LiveStatus = 'connecting' | 'live' | 'reconnecting' | 'closed';

/** Events kept in memory; older ones scroll off the bottom of the feed. */
export const MAX_EVENTS = 500;

interface State {
  status: LiveStatus;
  /** newest first */
  events: LiveEvent[];
  /** arrived while paused, newest first */
  pending: LiveEvent[];
  paused: boolean;
  presence: LivePresence[];
  /** ids from the first snapshot: rendered without the insert animation */
  initialIds: ReadonlySet<string>;
  receivedSnapshot: boolean;
}

type Action =
  | { type: 'status'; status: LiveStatus }
  | { type: 'snapshot'; snapshot: LiveSnapshot }
  | { type: 'events'; events: LiveEvent[] }
  | { type: 'presence'; presence: LivePresence[] }
  | { type: 'pause' }
  | { type: 'resume' };

const initialState: State = {
  status: 'connecting',
  events: [],
  pending: [],
  paused: false,
  presence: [],
  initialIds: new Set(),
  receivedSnapshot: false,
};

/** Prepends `incoming` (newest first) to `list`, dropping duplicates and anything past the cap. */
function merge(incoming: LiveEvent[], list: LiveEvent[]): LiveEvent[] {
  const seen = new Set<string>();
  const out: LiveEvent[] = [];
  for (const e of [...incoming, ...list]) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  // A reconnect snapshot can interleave with what we have, so keep the feed in time order.
  out.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
  return out.slice(0, MAX_EVENTS);
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'status':
      return state.status === action.status ? state : { ...state, status: action.status };
    case 'snapshot': {
      const newestFirst = [...action.snapshot.events].reverse();
      return {
        ...state,
        status: 'live',
        events: merge(newestFirst, state.events),
        presence: action.snapshot.presence,
        initialIds: state.receivedSnapshot
          ? state.initialIds
          : new Set(newestFirst.map((e) => e.id)),
        receivedSnapshot: true,
      };
    }
    case 'events': {
      const newestFirst = [...action.events].reverse();
      return state.paused
        ? { ...state, pending: merge(newestFirst, state.pending) }
        : { ...state, events: merge(newestFirst, state.events) };
    }
    case 'presence':
      return { ...state, presence: action.presence };
    case 'pause':
      return { ...state, paused: true };
    case 'resume':
      return { ...state, paused: false, pending: [], events: merge(state.pending, state.events) };
  }
}

function parse<T>(message: MessageEvent<string>): T | null {
  try {
    return JSON.parse(message.data) as T;
  } catch {
    return null;
  }
}

/**
 * Subscribes to `/stream/projects/:id/live/stream` (server-sent events). EventSource reconnects
 * by itself after network errors; HTTP errors (401, 429) close it, and `reconnect()` retries.
 */
export function useLiveStream(projectId: number) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // `attempt` is a dependency only to force a fresh connection on manual reconnect.
    void attempt;
    const source = new EventSource(`/stream/projects/${projectId}/live/stream`);
    dispatch({ type: 'status', status: 'connecting' });
    source.onopen = () => dispatch({ type: 'status', status: 'live' });
    source.onerror = () =>
      dispatch({
        type: 'status',
        status: source.readyState === EventSource.CLOSED ? 'closed' : 'reconnecting',
      });
    source.addEventListener('snapshot', (m) => {
      const snapshot = parse<LiveSnapshot>(m);
      if (snapshot) dispatch({ type: 'snapshot', snapshot });
    });
    source.addEventListener('events', (m) => {
      const data = parse<{ events: LiveEvent[] }>(m);
      if (data?.events.length) dispatch({ type: 'events', events: data.events });
    });
    source.addEventListener('presence', (m) => {
      const data = parse<{ presence: LivePresence[] }>(m);
      if (data) dispatch({ type: 'presence', presence: data.presence });
    });
    return () => source.close();
  }, [projectId, attempt]);

  const pause = useCallback(() => dispatch({ type: 'pause' }), []);
  const resume = useCallback(() => dispatch({ type: 'resume' }), []);
  const reconnect = useCallback(() => setAttempt((n) => n + 1), []);

  return { ...state, pause, resume, reconnect };
}
