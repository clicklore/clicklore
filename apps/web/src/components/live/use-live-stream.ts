'use client';

import type {
  LiveEvent,
  LivePresence,
  LivePresenceResponse,
  LiveSnapshot,
  LiveStreamMessage,
} from '@clicklore/protocol/api';
import { useCallback, useEffect, useReducer, useState } from 'react';
import { clientApi } from '@/lib/client-api';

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
  /** the most recently active sessions (at most 200) */
  presence: LivePresence[];
  /** all active sessions, which can be more than `presence` holds */
  presenceTotal: number;
  /** ids from the first snapshot: rendered without the insert animation */
  initialIds: ReadonlySet<string>;
  receivedSnapshot: boolean;
  /** events received after the snapshot, ever (drives the screen reader summary) */
  received: number;
}

type Action =
  | { type: 'status'; status: LiveStatus }
  | { type: 'snapshot'; snapshot: LiveSnapshot }
  | { type: 'events'; events: LiveEvent[] }
  | { type: 'presence'; presence: LivePresenceResponse }
  | { type: 'pause' }
  | { type: 'resume' };

const initialState: State = {
  status: 'connecting',
  events: [],
  pending: [],
  paused: false,
  presence: [],
  presenceTotal: 0,
  initialIds: new Set(),
  receivedSnapshot: false,
  received: 0,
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
        presenceTotal: action.snapshot.presenceTotal,
        initialIds: state.receivedSnapshot
          ? state.initialIds
          : new Set(newestFirst.map((e) => e.id)),
        receivedSnapshot: true,
      };
    }
    case 'events': {
      const newestFirst = [...action.events].reverse();
      const received = state.received + action.events.length;
      return state.paused
        ? { ...state, received, pending: merge(newestFirst, state.pending) }
        : { ...state, received, events: merge(newestFirst, state.events) };
    }
    case 'presence':
      return {
        ...state,
        presence: action.presence.presence,
        presenceTotal: action.presence.total,
      };
    case 'pause':
      return { ...state, paused: true };
    case 'resume':
      return { ...state, paused: false, pending: [], events: merge(state.pending, state.events) };
  }
}

type Message<E extends LiveStreamMessage['event']> = Extract<LiveStreamMessage, { event: E }>;

/** Typed listener for one event of the stream; malformed payloads are skipped. */
function on<E extends LiveStreamMessage['event']>(
  source: EventSource,
  event: E,
  handle: (data: Message<E>['data']) => void,
) {
  source.addEventListener(event, (message: MessageEvent<string>) => {
    let data: Message<E>['data'];
    try {
      data = JSON.parse(message.data) as Message<E>['data'];
    } catch {
      return;
    }
    handle(data);
  });
}

/**
 * Subscribes to `/stream/projects/:id/live/stream` (server-sent events). EventSource reconnects
 * by itself after network errors; HTTP errors (401, 429) close it, and `reconnect()` retries.
 * A 401 can't be fixed by reconnecting, so a closed stream checks the session first and goes to
 * the sign-in page when it has expired.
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
    source.onerror = () => {
      if (source.readyState !== EventSource.CLOSED) {
        dispatch({ type: 'status', status: 'reconnecting' });
        return;
      }
      dispatch({ type: 'status', status: 'closed' });
      // clientApi redirects to /login on 401; any other outcome leaves Reconnect to the user.
      clientApi('/api/auth/me').catch(() => undefined);
    };
    on(source, 'snapshot', (snapshot) => dispatch({ type: 'snapshot', snapshot }));
    on(source, 'events', (data) => {
      if (data.events.length) dispatch({ type: 'events', events: data.events });
    });
    on(source, 'presence', (presence) => dispatch({ type: 'presence', presence }));
    return () => source.close();
  }, [projectId, attempt]);

  const pause = useCallback(() => dispatch({ type: 'pause' }), []);
  const resume = useCallback(() => dispatch({ type: 'resume' }), []);
  const reconnect = useCallback(() => setAttempt((n) => n + 1), []);

  return { ...state, pause, resume, reconnect };
}
