import { FRICTION_TYPES } from '@clicklore/protocol';
import type { EventType, FrictionType, TrailEvent } from '@clicklore/protocol/api';
import {
  ArrowRightFromLine,
  Bug,
  CircleSlash,
  Copy,
  Eye,
  FileText,
  LogIn,
  type LucideIcon,
  MousePointerClick,
  Send,
  Sparkles,
  TextCursorInput,
  Undo2,
  UserCheck,
} from 'lucide-react';
import Link from 'next/link';
import { elementName, FRICTION_META } from '@/components/element-meta';
import { LocalTime } from '@/components/time';
import { formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';

const SESSION_LEVEL = new Set<EventType>(['session_start', 'identify']);

const isFriction = (t: EventType): t is FrictionType =>
  (FRICTION_TYPES as readonly string[]).includes(t);

const ICONS: Partial<Record<EventType, LucideIcon>> = {
  session_start: LogIn,
  pageview: FileText,
  page_leave: ArrowRightFromLine,
  click: MousePointerClick,
  impressions: Eye,
  field_input: TextCursorInput,
  form_submit: Send,
  form_abandon: CircleSlash,
  error: Bug,
  quick_back: Undo2,
  copy: Copy,
  custom: Sparkles,
  identify: UserCheck,
};

function describe(e: TrailEvent): React.ReactNode {
  const name = e.element ? (
    <strong className="font-medium">{e.label ?? elementName(e.element)}</strong>
  ) : null;
  if (isFriction(e.type))
    return (
      <>
        {FRICTION_META[e.type].label}
        {name && <> on {name}</>}
      </>
    );
  switch (e.type) {
    case 'session_start':
      return 'Session started';
    case 'click':
      return <>Clicked {name ?? 'something'}</>;
    case 'impressions':
      return <>Saw {e.detail ?? 'interactive elements'}</>;
    case 'field_input':
      return <>Typed in {name ?? 'a field'}</>;
    case 'form_submit':
      return <>Submitted {name ?? 'a form'}</>;
    case 'form_abandon':
      return <>Abandoned {name ?? 'a form'}</>;
    case 'error':
      return 'JavaScript error';
    case 'quick_back':
      return 'Went straight back';
    case 'copy':
      return <>Copied text from {name ?? 'the page'}</>;
    case 'custom':
      return (
        <>
          Event <strong className="font-medium">{e.detail}</strong>
        </>
      );
    case 'identify':
      return 'Identified';
    case 'page_leave':
      return 'Left page';
    default:
      return e.type.replace(/_/g, ' ');
  }
}

/** Secondary text shown under an event line. */
function secondary(e: TrailEvent): string | null {
  if (e.type === 'custom' || e.type === 'impressions') return null;
  const parts: string[] = [];
  if (e.detail) parts.push(e.detail);
  // The server's detail usually states the duration already; only add it when it doesn't.
  if (!e.detail && e.durationMs !== null && e.durationMs > 0 && e.type !== 'pageview') {
    parts.push(formatDuration(e.durationMs));
  }
  if (e.element?.source) parts.push(e.element.source);
  return parts.length ? parts.join(' · ') : null;
}

interface KeyedEvent {
  key: string;
  event: TrailEvent;
}

interface PageGroup {
  key: string;
  view: TrailEvent | null;
  events: KeyedEvent[];
}

/** Tie-break for events sharing a millisecond: session start, then the page view, then the rest. */
const RANK: Partial<Record<EventType, number>> = {
  session_start: 0,
  identify: 1,
  pageview: 2,
  page_leave: 9,
};

function ordered(events: TrailEvent[]): TrailEvent[] {
  return events
    .map((e, i) => ({ e, i, t: Date.parse(e.ts) }))
    .sort((a, b) => a.t - b.t || (RANK[a.e.type] ?? 5) - (RANK[b.e.type] ?? 5) || a.i - b.i)
    .map((x) => x.e);
}

function groupByPage(events: TrailEvent[]): PageGroup[] {
  const groups: PageGroup[] = [];
  let current: PageGroup = { key: 'before-first-view', view: null, events: [] };
  const seen = new Map<string, number>();
  for (const e of ordered(events)) {
    if (e.type === 'pageview') {
      if (current.view || current.events.length) groups.push(current);
      current = { key: `view|${e.ts}|${groups.length}`, view: e, events: [] };
    } else {
      // Events have no id; derive a stable key and disambiguate exact duplicates.
      const base = `${e.ts}|${e.type}|${e.element?.id ?? ''}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      current.events.push({ key: `${base}|${n}`, event: e });
    }
  }
  if (current.view || current.events.length) groups.push(current);
  return groups;
}

type Offset = (ts: string) => string;

export function Trail({
  events,
  start,
  featureHref,
}: {
  events: TrailEvent[];
  start: string;
  featureHref: (elementId: string) => string;
}) {
  const t0 = Date.parse(start);
  const offset: Offset = (ts) => {
    const s = Math.max(0, Math.round((Date.parse(ts) - t0) / 1000));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  };

  return (
    <ol className="space-y-4">
      {groupByPage(events).map((group) =>
        !group.view && group.events.every((k) => SESSION_LEVEL.has(k.event.type)) ? (
          <SessionLine key={group.key} events={group.events} />
        ) : (
          <PageGroupCard key={group.key} group={group} offset={offset} featureHref={featureHref} />
        ),
      )}
    </ol>
  );
}

/** Session-level events (start, identify) before the first page view, as one quiet line. */
function SessionLine({ events }: { events: KeyedEvent[] }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
      {events.map(({ key, event }) => {
        const Icon = event.type === 'identify' ? UserCheck : LogIn;
        return (
          <span key={key} className="inline-flex min-w-0 items-center gap-1.5">
            <Icon className="size-3.5 shrink-0" />
            {event.type === 'identify' ? 'Identified' : 'Session started'}
            {event.detail && <span className="truncate font-mono">{event.detail}</span>}
          </span>
        );
      })}
    </li>
  );
}

function PageGroupCard({
  group,
  offset,
  featureHref,
}: {
  group: PageGroup;
  offset: Offset;
  featureHref: (elementId: string) => string;
}) {
  return (
    <li className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center gap-3 border-b bg-muted/30 px-4 py-2.5">
        <FileText className="size-3.5 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs">
          {group.view?.path ?? group.view?.route ?? 'Before first page view'}
          {group.view?.path && group.view.route !== group.view.path && (
            <span className="ml-2 text-muted-foreground">{group.view.route}</span>
          )}
        </span>
        {group.view && (
          <LocalTime
            iso={group.view.ts}
            format="time"
            className="shrink-0 text-xs text-muted-foreground tabular"
          >
            {offset(group.view.ts)}
          </LocalTime>
        )}
      </div>
      {group.events.length > 0 && (
        <ol className="relative py-1.5">
          <span aria-hidden="true" className="absolute top-3 bottom-3 left-[27px] w-px bg-border" />
          {group.events.map(({ key, event }) => (
            <TrailLine key={key} event={event} offset={offset} featureHref={featureHref} />
          ))}
        </ol>
      )}
    </li>
  );
}

function TrailLine({
  event: e,
  offset,
  featureHref,
}: {
  event: TrailEvent;
  offset: Offset;
  featureHref: (elementId: string) => string;
}) {
  const friction = isFriction(e.type) || e.type === 'error';
  const Icon = isFriction(e.type) ? FRICTION_META[e.type].icon : (ICONS[e.type] ?? Sparkles);
  const sub = secondary(e);
  const line = (
    <>
      <span
        className={cn(
          'relative z-10 mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border bg-card',
          friction && 'border-friction/40 bg-friction-soft',
          e.type === 'click' && 'border-ember/40',
        )}
      >
        <Icon
          className={cn(
            'size-3 text-muted-foreground',
            friction && 'text-friction',
            e.type === 'click' && 'text-ember',
          )}
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate', friction && 'text-friction')}>{describe(e)}</span>
        {sub && (
          <span className="block truncate font-mono text-[11px] text-muted-foreground">{sub}</span>
        )}
      </span>
      <LocalTime
        iso={e.ts}
        format="time"
        className="shrink-0 pt-0.5 text-[11px] text-muted-foreground tabular"
      >
        {offset(e.ts)}
      </LocalTime>
    </>
  );
  const className = cn(
    'flex items-start gap-3 px-4 py-1.5 text-[13px]',
    friction && 'bg-friction-soft/40',
    e.type === 'impressions' && 'opacity-60',
  );
  return (
    <li>
      {e.element ? (
        <Link
          href={featureHref(e.element.id)}
          className={cn(className, 'transition-colors hover:bg-muted/50')}
        >
          {line}
        </Link>
      ) : (
        <div className={className}>{line}</div>
      )}
    </li>
  );
}
