import type {
  LiveEvent,
  LivePresence,
  LivePresenceResponse,
  LiveSnapshot,
} from '@clicklore/protocol/api';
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
  | { event: 'presence'; data: LivePresenceResponse };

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
  /** sessions tracked per watched project; the least recently active are dropped beyond this */
  maxPresence?: number;
  /** sessions listed per presence frame (the most recent) */
  presenceLimit?: number;
  /** minimum time between presence frames */
  presenceIntervalMs?: number;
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
  /** by session id, least recently active first */
  presence: Map<string, PresenceEntry>;
  presenceVersion: number;
  presenceSentMs: number;
  timer: ReturnType<typeof setInterval>;
}

export class LiveHub {
  private readonly projects = new Map<number, ProjectState>();
  private readonly perUser = new Map<string, number>();
  private readonly flushMs: number;
  private readonly maxQueue: number;
  private readonly presenceWindowMs: number;
  private readonly maxPresence: number;
  private readonly presenceLimit: number;
  private readonly presenceIntervalMs: number;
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
    this.maxPresence = options.maxPresence ?? 500;
    this.presenceLimit = options.presenceLimit ?? 200;
    this.presenceIntervalMs = options.presenceIntervalMs ?? 1000;
    this.snapshotSize = options.snapshotSize ?? 100;
    this.maxPerProject = options.maxPerProject ?? 20;
    this.maxPerUser = options.maxPerUser ?? 10;
    this.now = options.now ?? Date.now;
    this.onError = options.onError ?? (() => undefined);
  }

  /** Sessions active right now: from memory while someone watches the project, else from ClickHouse. */
  async presence(projectId: number): Promise<LivePresenceResponse> {
    const state = this.projects.get(projectId);
    if (state) return this.presenceFrame(state);
    return this.source.presence(projectId, this.presenceWindowMs, this.presenceLimit);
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
        existing
          ? Promise.resolve(null)
          : this.source.presence(projectId, this.presenceWindowMs, this.maxPresence),
      ]);
      if (seeded) this.seedPresence(state, seeded.presence);
      const presence = this.presenceFrame(state);
      return {
        snapshot: { events, presence: presence.presence, presenceTotal: presence.total },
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
      presenceSentMs: Number.NEGATIVE_INFINITY,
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
    const now = this.now();
    this.expirePresence(state, now);
    // Presence changes with nearly every event; it is re-sent at most once per interval.
    const presenceDue = now - state.presenceSentMs >= this.presenceIntervalMs;
    let presence: LivePresenceResponse | null = null;
    for (const subscriber of state.subscribers) {
      if (!subscriber.started) continue;
      if (subscriber.queue.length > 0) {
        const events = subscriber.queue;
        subscriber.queue = [];
        this.send(subscriber, { event: 'events', data: { events } });
      }
      if (presenceDue && subscriber.presenceVersion !== state.presenceVersion) {
        presence ??= this.presenceFrame(state);
        subscriber.presenceVersion = state.presenceVersion;
        this.send(subscriber, { event: 'presence', data: presence });
      }
    }
    if (presence) state.presenceSentMs = now;
  }

  private send(subscriber: Subscriber, message: LiveMessage): void {
    try {
      subscriber.sink(message);
    } catch (error) {
      this.onError(error);
    }
  }

  private seedPresence(state: ProjectState, sessions: LivePresence[]): void {
    const oldestFirst = sessions
      .map((p) => ({ ...p, lastMs: Date.parse(p.lastTs) }))
      .sort((a, b) => a.lastMs - b.lastMs);
    for (const entry of oldestFirst) {
      const current = state.presence.get(entry.sessionId);
      if (!current || current.lastMs < entry.lastMs) this.setPresence(state, entry);
    }
    state.presenceVersion++;
  }

  /** Inserts as the most recently active session, dropping the least recent beyond the cap. */
  private setPresence(state: ProjectState, entry: PresenceEntry): void {
    state.presence.delete(entry.sessionId);
    state.presence.set(entry.sessionId, entry);
    if (state.presence.size > this.maxPresence) {
      const oldest = state.presence.keys().next();
      if (!oldest.done) state.presence.delete(oldest.value);
    }
  }

  private touchPresence(state: ProjectState, event: LiveEvent): void {
    const lastMs = Date.parse(event.ts);
    const entry = state.presence.get(event.sessionId);
    if (entry && entry.lastMs > lastMs) {
      entry.events++;
    } else {
      this.setPresence(state, {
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

  private expirePresence(state: ProjectState, now: number): void {
    const cutoff = now - this.presenceWindowMs;
    let removed = false;
    for (const [sessionId, entry] of state.presence) {
      if (entry.lastMs < cutoff) {
        state.presence.delete(sessionId);
        removed = true;
      }
    }
    if (removed) state.presenceVersion++;
  }

  private presenceFrame(state: ProjectState): LivePresenceResponse {
    const presence = [...state.presence.values()]
      .sort((a, b) => b.lastMs - a.lastMs)
      .slice(0, this.presenceLimit)
      .map(({ lastMs: _lastMs, ...p }) => p);
    return { presence, total: state.presence.size };
  }
}
