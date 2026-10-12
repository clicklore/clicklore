import type { LiveEvent, LivePresence, LiveSnapshot } from '@clicklore/protocol/api';
import type { NormalizedBatch } from '../clickhouse/rows';
import type { LiveDirectory } from './directory';
import { actionPhrase, toLiveRow } from './events';
import type { LiveSource } from './source';

/**
 * In-process fan-out of freshly stored events to dashboard live streams.
 *
 * Single-instance by design: ingest and the stream must run in the same process. To scale out,
 * `publish` would push the batch onto a shared channel (Redis pub/sub, NATS subject per project)
 * and every instance would feed its local subscribers from that channel instead.
 */

export type LiveMessage =
  | { event: 'events'; data: { events: LiveEvent[] } }
  | { event: 'presence'; data: { presence: LivePresence[] } };

export type LiveSink = (message: LiveMessage) => void;

export interface LiveSubscription {
  snapshot: LiveSnapshot;
  /** Call after the snapshot was written; queued events (minus those already in it) follow. */
  start(): void;
  close(): void;
}

export class LiveCapacityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LiveCapacityError';
  }
}

export interface LiveHubOptions {
  flushMs?: number;
  /** per subscriber; the oldest events are dropped beyond this */
  maxQueue?: number;
  presenceWindowMs?: number;
  snapshotSize?: number;
  maxPerProject?: number;
  maxPerUser?: number;
  now?: () => number;
  onError?: (error: unknown) => void;
}

interface Subscriber {
  userId: string;
  sink: LiveSink;
  queue: LiveEvent[];
  started: boolean;
  presenceVersion: number;
}

interface PresenceEntry extends LivePresence {
  lastMs: number;
}

interface ProjectState {
  subscribers: Set<Subscriber>;
  presence: Map<string, PresenceEntry>;
  presenceVersion: number;
  timer: ReturnType<typeof setInterval>;
}

export class LiveHub {
  private readonly projects = new Map<number, ProjectState>();
  private readonly perUser = new Map<string, number>();
  private readonly flushMs: number;
  private readonly maxQueue: number;
  private readonly presenceWindowMs: number;
  private readonly snapshotSize: number;
  private readonly maxPerProject: number;
  private readonly maxPerUser: number;
  private readonly now: () => number;
  private readonly onError: (error: unknown) => void;

  constructor(
    private readonly source: LiveSource,
    private readonly directory: Pick<LiveDirectory, 'learn'> | null,
    options: LiveHubOptions = {},
  ) {
    this.flushMs = options.flushMs ?? 250;
    this.maxQueue = options.maxQueue ?? 2000;
    this.presenceWindowMs = options.presenceWindowMs ?? 5 * 60_000;
    this.snapshotSize = options.snapshotSize ?? 100;
    this.maxPerProject = options.maxPerProject ?? 20;
    this.maxPerUser = options.maxPerUser ?? 10;
    this.now = options.now ?? Date.now;
    this.onError = options.onError ?? (() => undefined);
  }

  /** Sessions active right now: from memory while someone watches the project, else from ClickHouse. */
  async presence(projectId: number): Promise<LivePresence[]> {
    const state = this.projects.get(projectId);
    if (state) return this.presenceList(state);
    return this.source.presence(projectId, this.presenceWindowMs);
  }

  /** Number of open streams for a project (for tests and diagnostics). */
  subscribers(projectId: number): number {
    return this.projects.get(projectId)?.subscribers.size ?? 0;
  }

  async subscribe(projectId: number, userId: string, sink: LiveSink): Promise<LiveSubscription> {
    const existing = this.projects.get(projectId);
    if (existing && existing.subscribers.size >= this.maxPerProject) {
      throw new LiveCapacityError('Too many live streams are open for this project');
    }
    if ((this.perUser.get(userId) ?? 0) >= this.maxPerUser) {
      throw new LiveCapacityError('Too many live streams are open for this account');
    }

    // Register first so nothing published while the snapshot loads is lost; it queues until start().
    const subscriber: Subscriber = { userId, sink, queue: [], started: false, presenceVersion: -1 };
    const state = existing ?? this.openProject(projectId);
    state.subscribers.add(subscriber);
    this.perUser.set(userId, (this.perUser.get(userId) ?? 0) + 1);

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      this.unsubscribe(projectId, subscriber);
    };

    try {
      const [events, seeded] = await Promise.all([
        this.source.recent(projectId, this.snapshotSize),
        existing ? Promise.resolve(null) : this.source.presence(projectId, this.presenceWindowMs),
      ]);
      if (seeded) this.seedPresence(state, seeded);
      return {
        snapshot: { events, presence: this.presenceList(state) },
        start: () => {
          if (closed) return;
          const known = new Set(events.map((e) => e.id));
          subscriber.queue = subscriber.queue.filter((e) => !known.has(e.id));
          subscriber.presenceVersion = state.presenceVersion;
          subscriber.started = true;
        },
        close,
      };
    } catch (error) {
      close();
      throw error;
    }
  }

  /** Called by ingest after a batch's events were stored. Never throws, never blocks ingest. */
  publish(batch: NormalizedBatch): void {
    this.directory?.learn(batch);
    const first = batch.events[0];
    if (!first) return;
    const projectId = first.project_id;
    if (!this.projects.has(projectId)) return;
    const rows = batch.events.filter((e) => e.type !== 'impressions').map(toLiveRow);
    if (rows.length === 0) return;
    this.source.toLiveEvents(projectId, rows).then(
      (events) => this.deliver(projectId, events),
      (error: unknown) => this.onError(error),
    );
  }

  close(): void {
    for (const state of this.projects.values()) clearInterval(state.timer);
    this.projects.clear();
    this.perUser.clear();
  }

  private openProject(projectId: number): ProjectState {
    const state: ProjectState = {
      subscribers: new Set(),
      presence: new Map(),
      presenceVersion: 0,
      timer: setInterval(() => this.flush(state), this.flushMs),
    };
    state.timer.unref?.();
    this.projects.set(projectId, state);
    return state;
  }

  private unsubscribe(projectId: number, subscriber: Subscriber): void {
    const state = this.projects.get(projectId);
    if (state?.subscribers.delete(subscriber)) {
      const left = (this.perUser.get(subscriber.userId) ?? 1) - 1;
      if (left > 0) this.perUser.set(subscriber.userId, left);
      else this.perUser.delete(subscriber.userId);
    }
    if (state && state.subscribers.size === 0) {
      clearInterval(state.timer);
      this.projects.delete(projectId);
    }
  }

  private deliver(projectId: number, events: LiveEvent[]): void {
    const state = this.projects.get(projectId);
    if (!state || events.length === 0) return;
    for (const event of events) this.touchPresence(state, event);
    for (const subscriber of state.subscribers) {
      subscriber.queue.push(...events);
      const overflow = subscriber.queue.length - this.maxQueue;
      if (overflow > 0) subscriber.queue.splice(0, overflow);
    }
  }

  private flush(state: ProjectState): void {
    this.expirePresence(state);
    let presence: LivePresence[] | null = null;
    for (const subscriber of state.subscribers) {
      if (!subscriber.started) continue;
      if (subscriber.queue.length > 0) {
        const events = subscriber.queue;
        subscriber.queue = [];
        this.send(subscriber, { event: 'events', data: { events } });
      }
      if (subscriber.presenceVersion !== state.presenceVersion) {
        presence ??= this.presenceList(state);
        subscriber.presenceVersion = state.presenceVersion;
        this.send(subscriber, { event: 'presence', data: { presence } });
      }
    }
  }

  private send(subscriber: Subscriber, message: LiveMessage): void {
    try {
      subscriber.sink(message);
    } catch (error) {
      this.onError(error);
    }
  }

  private seedPresence(state: ProjectState, sessions: LivePresence[]): void {
    for (const p of sessions) {
      const lastMs = Date.parse(p.lastTs);
      const current = state.presence.get(p.sessionId);
      if (!current || current.lastMs < lastMs) state.presence.set(p.sessionId, { ...p, lastMs });
    }
    state.presenceVersion++;
  }

  private touchPresence(state: ProjectState, event: LiveEvent): void {
    const lastMs = Date.parse(event.ts);
    const entry = state.presence.get(event.sessionId);
    if (entry && entry.lastMs > lastMs) {
      entry.events++;
    } else {
      state.presence.set(event.sessionId, {
        sessionId: event.sessionId,
        personId: event.personId,
        userId: event.userId,
        personName: event.personName ?? entry?.personName ?? null,
        route: event.route,
        lastTs: event.ts,
        lastAction: actionPhrase(event),
        events: (entry?.events ?? 0) + 1,
        lastMs,
      });
    }
    state.presenceVersion++;
  }

  private expirePresence(state: ProjectState): void {
    const cutoff = this.now() - this.presenceWindowMs;
    let removed = false;
    for (const [sessionId, entry] of state.presence) {
      if (entry.lastMs < cutoff) {
        state.presence.delete(sessionId);
        removed = true;
      }
    }
    if (removed) state.presenceVersion++;
  }

  private presenceList(state: ProjectState): LivePresence[] {
    return [...state.presence.values()]
      .sort((a, b) => b.lastMs - a.lastMs)
      .map(({ lastMs: _lastMs, ...p }) => p);
  }
}
