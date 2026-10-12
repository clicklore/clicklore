'use client';

import type { LiveCategory, LiveEvent } from '@clicklore/protocol/api';
import { Pause, Play, Radio, RotateCw, Search, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { useNow } from '@/components/time';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCompact } from '@/lib/format';
import { cn } from '@/lib/utils';
import { CATEGORY_META, LIVE_CATEGORIES, PROBLEM_CATEGORIES } from './categories';
import { LiveEventRow } from './live-event-row';
import { PresencePanel } from './presence-panel';
import { searchText } from './sentence';
import { type LiveStatus, useLiveStream } from './use-live-stream';

const SPARK_SECONDS = 60;
/** Identical actions this close together render as one row with a count. */
const COLLAPSE_MS = 3000;
/** Screen readers hear a summary of new events at most this often, not every event. */
const ANNOUNCE_MS = 30_000;

interface FeedItem {
  event: LiveEvent;
  count: number;
}

/** Collapses runs of the same action (same session, element and outcome) into one row. */
function collapseRuns(events: LiveEvent[]): FeedItem[] {
  const items: FeedItem[] = [];
  let previous: LiveEvent | null = null;
  for (const e of events) {
    const last = items.at(-1);
    if (
      last &&
      previous &&
      e.sessionId === previous.sessionId &&
      e.type === previous.type &&
      e.element?.id === previous.element?.id &&
      e.label === previous.label &&
      e.detail === previous.detail &&
      e.route === previous.route &&
      Date.parse(previous.ts) - Date.parse(e.ts) <= COLLAPSE_MS
    ) {
      last.count++;
    } else {
      items.push({ event: e, count: 1 });
    }
    previous = e;
  }
  return items;
}

export function LiveView({
  projectId,
  playgroundUrl,
}: {
  projectId: number;
  /** dev only: link to the playground pointed at this project */
  playgroundUrl: string | null;
}) {
  // The view itself never ticks: relative times and the rolling counters update in small leaf
  // components, so the (memoised) feed rows only re-render when the events change.
  const live = useLiveStream(projectId);
  const [hidden, setHidden] = useState<ReadonlySet<LiveCategory>>(new Set());
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());

  const counts = useMemo(() => {
    const c = Object.fromEntries(LIVE_CATEGORIES.map((k) => [k, 0])) as Record<
      LiveCategory,
      number
    >;
    for (const e of live.events) c[e.category]++;
    return c;
  }, [live.events]);

  const visible = useMemo(
    () =>
      collapseRuns(
        live.events.filter(
          (e) =>
            (problemsOnly ? PROBLEM_CATEGORIES.has(e.category) : !hidden.has(e.category)) &&
            (!deferredQuery || searchText(e).includes(deferredQuery)),
        ),
      ),
    [live.events, hidden, problemsOnly, deferredQuery],
  );

  const toggle = (category: LiveCategory) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });

  const empty = live.receivedSnapshot && live.events.length === 0 && live.pending.length === 0;

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            Live <StatusPill status={live.status} paused={live.paused} />
          </span>
        }
        description="Every click, page view, input and error, the moment it happens."
        actions={
          <>
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Person, element or route…"
                aria-label="Search the live feed"
                className="h-8 pl-8 text-[13px]"
              />
            </div>
            <PlaybackButton
              status={live.status}
              paused={live.paused}
              pending={live.pending.length}
              onPause={live.pause}
              onResume={live.resume}
              onReconnect={live.reconnect}
            />
          </>
        }
      />

      <LiveCounters events={live.events} pending={live.pending} sessions={live.presenceTotal} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="min-w-0 rounded-lg border bg-card">
          <div className="border-b px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1">
              {LIVE_CATEGORIES.map((category) => {
                const meta = CATEGORY_META[category];
                const on = problemsOnly ? PROBLEM_CATEGORIES.has(category) : !hidden.has(category);
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={on}
                    disabled={problemsOnly}
                    onClick={() => toggle(category)}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors',
                      on
                        ? 'bg-background text-foreground'
                        : 'border-dashed bg-transparent text-muted-foreground opacity-70',
                      'hover:border-foreground/20 disabled:cursor-default',
                    )}
                  >
                    <span
                      aria-hidden
                      className="size-2 rounded-[2px]"
                      style={{ background: meta.color, opacity: on ? 1 : 0.4 }}
                    />
                    {meta.label}
                    <span className="text-muted-foreground tabular">
                      {formatCompact(counts[category])}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={problemsOnly}
                onClick={() => setProblemsOnly((v) => !v)}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs transition-colors hover:border-friction/40 sm:ml-auto',
                  problemsOnly
                    ? 'border-friction/50 bg-friction-soft text-friction'
                    : 'text-muted-foreground',
                )}
              >
                <TriangleAlert className="size-3" /> Friction only
              </button>
            </div>
          </div>

          {live.paused && live.pending.length > 0 && (
            <button
              type="button"
              onClick={live.resume}
              className="w-full border-b bg-ember-soft px-4 py-1.5 text-center text-xs font-medium text-ember-strong hover:bg-ember-soft/70"
            >
              {formatCompact(live.pending.length)} new event{live.pending.length === 1 ? '' : 's'}
              {' · '}resume
            </button>
          )}

          {!live.receivedSnapshot ? (
            <FeedSkeleton />
          ) : empty ? (
            <div className="p-4">
              <EmptyState
                icon={Radio}
                title="Waiting for activity"
                description="Open your app and click around: every click, page view, input and error shows up here within a second."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {playgroundUrl && (
                      <Button asChild size="sm">
                        <a href={playgroundUrl} target="_blank" rel="noreferrer">
                          Open the playground
                        </a>
                      </Button>
                    )}
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/p/${projectId}/settings`}>Install snippet</Link>
                    </Button>
                  </div>
                }
              />
            </div>
          ) : visible.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              No events match these filters.
            </p>
          ) : (
            // A log, but not a live region: announcing every event would drown screen readers.
            <ul role="log" aria-live="off" aria-label="Live events">
              {visible.map(({ event, count }) => (
                <LiveEventRow
                  key={event.id}
                  event={event}
                  count={count}
                  projectId={projectId}
                  animate={!live.initialIds.has(event.id)}
                />
              ))}
            </ul>
          )}
        </section>

        <PresencePanel presence={live.presence} total={live.presenceTotal} projectId={projectId} />
      </div>
      <FeedAnnouncer received={live.received} />
    </>
  );
}

/** "12 new events": a polite summary every `ANNOUNCE_MS` when something arrived. */
function FeedAnnouncer({ received }: { received: number }) {
  const [message, setMessage] = useState('');
  const receivedRef = useRef(received);
  const announcedRef = useRef(received);
  useEffect(() => {
    receivedRef.current = received;
  }, [received]);
  useEffect(() => {
    const id = setInterval(() => {
      const fresh = receivedRef.current - announcedRef.current;
      announcedRef.current = receivedRef.current;
      if (fresh > 0) {
        setMessage(`${formatCompact(fresh)} new ${fresh === 1 ? 'event' : 'events'} in the feed`);
      }
    }, ANNOUNCE_MS);
    return () => clearInterval(id);
  }, []);
  return (
    <p className="sr-only" role="status">
      {message}
    </p>
  );
}

/** The three counters above the feed; re-render every second on their own. */
function LiveCounters({
  events,
  pending,
  sessions,
}: {
  events: LiveEvent[];
  pending: LiveEvent[];
  sessions: number;
}) {
  const now = useNow();
  const rates = useMemo(() => rollingRates([pending, events], now), [pending, events, now]);
  return (
    <section className="mb-5 grid gap-2 sm:grid-cols-3">
      <Counter label="Active sessions" value={sessions} hint="last 5 minutes" />
      <Counter label="Events" value={rates.lastMinute} hint="last minute">
        <Sparkline buckets={rates.perSecond} />
      </Counter>
      <Counter
        label="Friction & errors"
        value={rates.problemsLastFive}
        hint="last 5 minutes"
        tone={rates.problemsLastFive > 0 ? 'friction' : undefined}
      />
    </section>
  );
}

function PlaybackButton({
  status,
  paused,
  pending,
  onPause,
  onResume,
  onReconnect,
}: {
  status: LiveStatus;
  paused: boolean;
  pending: number;
  onPause: () => void;
  onResume: () => void;
  onReconnect: () => void;
}) {
  if (status === 'closed') {
    return (
      <Button size="sm" variant="outline" onClick={onReconnect}>
        <RotateCw /> Reconnect
      </Button>
    );
  }
  if (paused) {
    return (
      <Button size="sm" onClick={onResume}>
        <Play /> Resume
        {pending > 0 && (
          <span className="rounded bg-primary-foreground/20 px-1 tabular">
            {formatCompact(pending)} new
          </span>
        )}
      </Button>
    );
  }
  return (
    <Button size="sm" variant="outline" onClick={onPause}>
      <Pause /> Pause
    </Button>
  );
}

function rollingRates(lists: LiveEvent[][], now: number) {
  const perSecond = new Array<number>(SPARK_SECONDS).fill(0);
  let lastMinute = 0;
  let problemsLastFive = 0;
  for (const events of lists) {
    for (const e of events) {
      const age = now - Date.parse(e.ts);
      if (age < 0 || age >= 5 * 60_000) continue;
      if (PROBLEM_CATEGORIES.has(e.category)) problemsLastFive++;
      if (age < SPARK_SECONDS * 1000) {
        lastMinute++;
        const bucket = SPARK_SECONDS - 1 - Math.floor(age / 1000);
        perSecond[bucket] = (perSecond[bucket] ?? 0) + 1;
      }
    }
  }
  return { perSecond, lastMinute, problemsLastFive };
}

function Counter({
  label,
  value,
  hint,
  tone,
  children,
}: {
  label: string;
  value: number;
  hint: string;
  tone?: 'friction';
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-3 rounded-lg border bg-card px-4 py-3">
      <div>
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 flex items-baseline gap-1.5">
          <span
            className={cn(
              'text-xl font-semibold tracking-tight tabular',
              tone === 'friction' && 'text-friction',
            )}
          >
            {formatCompact(value)}
          </span>
          <span className="text-[11px] text-muted-foreground">{hint}</span>
        </div>
      </div>
      {children}
    </div>
  );
}

/** One bar per second over the last minute, newest on the right. */
function Sparkline({ buckets }: { buckets: number[] }) {
  const max = Math.max(1, ...buckets);
  const width = 120;
  const height = 28;
  const bar = width / buckets.length;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {buckets.map((n, i) => {
        const h = n === 0 ? 1 : Math.max(2, (n / max) * height);
        return (
          <rect
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed-size series, index is the second
            key={i}
            x={i * bar}
            y={height - h}
            width={Math.max(1, bar - 0.6)}
            height={h}
            rx={0.6}
            fill={n === 0 ? 'var(--chart-grid)' : 'var(--ember)'}
          />
        );
      })}
    </svg>
  );
}

const STATUS: Record<LiveStatus | 'paused', { label: string; dot: string; pulse: boolean }> = {
  live: { label: 'Live', dot: 'bg-usage', pulse: true },
  connecting: { label: 'Connecting…', dot: 'bg-muted-foreground', pulse: true },
  reconnecting: { label: 'Reconnecting…', dot: 'bg-ember', pulse: true },
  closed: { label: 'Disconnected', dot: 'bg-friction', pulse: false },
  paused: { label: 'Paused', dot: 'bg-muted-foreground', pulse: false },
};

function StatusPill({ status, paused }: { status: LiveStatus; paused: boolean }) {
  const s = STATUS[paused && status === 'live' ? 'paused' : status];
  return (
    <span
      role="status"
      className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2 py-0.5 text-xs font-normal text-muted-foreground"
    >
      <span className="relative flex size-2">
        {s.pulse && (
          <span
            className={cn(
              'absolute inline-flex size-full animate-ping rounded-full opacity-60',
              s.dot,
            )}
          />
        )}
        <span className={cn('relative inline-flex size-2 rounded-full', s.dot)} />
      </span>
      {s.label}
    </span>
  );
}

function FeedSkeleton() {
  return (
    <ul aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder rows
          key={i}
          className="flex items-center gap-3 border-b px-4 py-3 last:border-b-0"
        >
          <span className="size-6 animate-pulse rounded-md bg-muted" />
          <span
            className="h-3 flex-1 animate-pulse rounded bg-muted"
            style={{ maxWidth: `${40 + ((i * 17) % 45)}%` }}
          />
          <span className="h-3 w-10 animate-pulse rounded bg-muted" />
        </li>
      ))}
    </ul>
  );
}
