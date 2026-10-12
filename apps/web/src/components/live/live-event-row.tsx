'use client';

import { FRICTION_TYPES } from '@clicklore/protocol';
import type { FrictionType, LiveEvent } from '@clicklore/protocol/api';
import Link from 'next/link';
import { memo } from 'react';
import { elementOrigin, FRICTION_META } from '@/components/element-meta';
import { cn } from '@/lib/utils';
import { CATEGORY_META, PROBLEM_CATEGORIES } from './categories';
import { sentenceFor } from './sentence';
import { ago } from './use-now';

function isFriction(type: LiveEvent['type']): type is FrictionType {
  return (FRICTION_TYPES as readonly string[]).includes(type);
}

export const LiveEventRow = memo(function LiveEventRow({
  event,
  count,
  projectId,
  now,
  animate,
}: {
  event: LiveEvent;
  /** consecutive identical events collapsed into this row */
  count: number;
  projectId: number;
  now: number;
  animate: boolean;
}) {
  const s = sentenceFor(event);
  const meta = CATEGORY_META[event.category];
  const Icon = isFriction(event.type) ? FRICTION_META[event.type].icon : meta.icon;
  const problem = PROBLEM_CATEGORIES.has(event.category);
  const origin = event.element ? elementOrigin(event.element) : null;
  const showRoute = !s.targetIsRoute;

  return (
    <li
      className={cn(
        'group relative flex items-start gap-3 border-b px-4 py-2 last:border-b-0 hover:bg-muted/40',
        problem && 'bg-friction-soft/60 hover:bg-friction-soft',
        animate && 'animate-in fade-in-0 slide-in-from-top-1 duration-300',
      )}
    >
      {problem && <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-friction" />}
      <span
        className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border bg-background"
        title={meta.label}
      >
        <Icon className="size-3.5" style={{ color: meta.color }} aria-hidden="true" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] leading-6">
          <Link
            href={`/p/${projectId}/sessions/${event.sessionId}`}
            className="font-medium text-foreground after:absolute after:inset-0"
            title="Open this session's trail"
          >
            {s.actor}
          </Link>{' '}
          <span className="text-muted-foreground">{s.verb}</span>
          {s.target && (
            <>
              {' '}
              <span className={cn('font-medium', s.targetIsRoute && 'font-mono text-[12px]')}>
                {s.target}
              </span>
            </>
          )}
          {s.quote !== null && (
            <span className="text-muted-foreground">
              : <span className="text-foreground">“{s.quote}”</span>
            </span>
          )}
          {s.suffix && (
            <span className={cn('text-muted-foreground', problem && 'text-friction')}>
              {' '}
              {s.suffix}
            </span>
          )}
          {count > 1 && (
            <span className="ml-1.5 rounded bg-muted px-1 py-px text-[11px] font-medium text-muted-foreground tabular">
              ×{count}
            </span>
          )}
        </p>
        {(s.detail || origin || showRoute) && (
          <div className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
            {showRoute && (
              <span className="shrink-0 rounded border bg-background px-1 font-mono">
                {event.route}
              </span>
            )}
            {s.detail && (
              <span className={cn('truncate', problem && 'text-friction')}>{s.detail}</span>
            )}
            {origin && <span className="truncate font-mono opacity-80">{origin}</span>}
          </div>
        )}
      </div>

      <time
        dateTime={event.ts}
        title={new Date(event.ts).toLocaleString()}
        className="mt-0.5 shrink-0 text-[11px] text-muted-foreground tabular"
      >
        {ago(event.ts, now)}
      </time>
    </li>
  );
});
