'use client';

import { useState } from 'react';
import {
  ElementCell,
  FRICTION_META,
  FRICTION_TYPES,
  type FrictionType,
  formatNumber,
  MagnitudeBar,
} from '@/components/element-meta';
import { cn } from '@/lib/utils';
import { FRICTION_ROWS, FRICTION_TOTALS } from './data';

const MAX = Math.max(...FRICTION_ROWS.map((r) => r.events));

export function FrictionPanel() {
  const [type, setType] = useState<FrictionType | null>(null);
  const rows = FRICTION_ROWS.filter((r) => !type || r.type === type);

  return (
    <div>
      <div className="grid grid-cols-2 gap-px border-b bg-border sm:grid-cols-3 lg:grid-cols-6">
        {FRICTION_TYPES.map((t) => {
          const meta = FRICTION_META[t];
          const Icon = meta.icon;
          const active = type === t;
          return (
            <button
              key={t}
              type="button"
              aria-pressed={active}
              onClick={() => setType(active ? null : t)}
              className={cn(
                'relative bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40',
                active && 'bg-friction-soft/50 hover:bg-friction-soft/60',
              )}
            >
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Icon className="size-3.5 text-friction" aria-hidden="true" />
                {meta.label}
              </span>
              <span className="mt-1 block text-lg font-semibold tracking-tight tabular">
                {formatNumber(FRICTION_TOTALS[t].events)}
              </span>
              <span className="block text-xs text-muted-foreground tabular">
                {formatNumber(FRICTION_TOTALS[t].people)} people
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-friction"
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="flex h-9 items-center justify-between border-b px-4 text-xs text-muted-foreground">
        <span>{type ? FRICTION_META[type].label : 'Top friction, all signals'}</span>
        <span className="flex gap-6">
          <span className="w-14 text-right">Events</span>
          <span className="hidden w-14 text-right sm:inline">People</span>
        </span>
      </div>
      <ul>
        {rows.map((r) => {
          const meta = FRICTION_META[r.type];
          const Icon = meta.icon;
          return (
            <li
              key={r.id}
              className="relative flex min-h-14 items-center gap-4 border-b px-4 py-2 text-[13px] last:border-b-0"
            >
              <MagnitudeBar value={r.events / MAX} tone="friction" />
              <ElementCell
                element={r.element}
                className="relative w-56 shrink-0 md:w-72 lg:w-[23rem]"
              />
              <span className="relative hidden min-w-0 flex-1 md:block">
                <span className="flex items-center gap-1.5 text-friction">
                  <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="font-medium">{meta.label}</span>
                </span>
                {r.detail && (
                  <span className="block truncate font-mono text-[11px] text-muted-foreground">
                    {r.detail}
                  </span>
                )}
              </span>
              <span className="relative ml-auto flex shrink-0 gap-6 tabular">
                <span className="w-14 text-right font-medium text-friction">
                  {formatNumber(r.events)}
                </span>
                <span className="hidden w-14 text-right text-muted-foreground sm:inline">
                  {formatNumber(r.people)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
