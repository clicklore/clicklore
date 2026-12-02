'use client';

import { Calendar, ChevronsUpDown } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { LogoMark } from '@/components/logo';
import { cn } from '@/lib/utils';
import { AskPanel } from './ask-panel';
import { FeaturesPanel } from './features-panel';
import { FrictionPanel } from './friction-panel';
import { TrailPanel } from './trail-panel';

const TABS = [
  { id: 'features', label: 'Features', count: '9', panel: FeaturesPanel },
  { id: 'friction', label: 'Friction', count: '1,049', panel: FrictionPanel },
  { id: 'trail', label: 'Session trail', panel: TrailPanel },
  { id: 'ask', label: 'Ask', panel: AskPanel },
] as const;

type TabId = (typeof TABS)[number]['id'];

/** The dashboard's visual grammar with a fictional sample project; every tab is interactive. */
export function DashboardPreview({ className }: { className?: string }) {
  const [active, setActive] = useState<TabId>('features');
  const base = useId();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKey(e: React.KeyboardEvent, i: number) {
    const next =
      e.key === 'ArrowRight'
        ? (i + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (i - 1 + TABS.length) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : -1;
    if (next < 0) return;
    e.preventDefault();
    const id = TABS[next]!.id;
    setActive(id);
    refs.current[id]?.focus();
  }

  return (
    <div className={cn('overflow-hidden rounded-xl border bg-card', className)}>
      <div className="flex h-12 items-center gap-3 border-b bg-sidebar px-4">
        <LogoMark className="size-4" />
        <span className="flex min-w-0 items-center gap-1.5 text-[13px]">
          <span className="truncate font-medium">Acme Billing</span>
          <ChevronsUpDown className="size-3 text-muted-foreground" aria-hidden="true" />
          <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">
            app.acme.test
          </span>
        </span>
        <span className="ml-auto flex items-center gap-2">
          <span className="hidden h-5 items-center rounded-md bg-muted px-1.5 text-[11px] text-muted-foreground sm:inline-flex">
            Sample data
          </span>
          <span className="inline-flex h-7 items-center gap-1.5 rounded-md border bg-background px-2 text-xs shadow-xs">
            <Calendar className="size-3.5 text-muted-foreground" aria-hidden="true" />
            Last 7 days
          </span>
        </span>
      </div>

      <div
        role="tablist"
        aria-label="Dashboard views"
        className="flex items-center gap-4 overflow-x-auto border-b px-4"
      >
        {TABS.map((t, i) => {
          const selected = active === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(t.id)}
              onKeyDown={(e) => onKey(e, i)}
              className={cn(
                '-mb-px inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 border-transparent text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground',
                selected && 'border-ember text-foreground',
              )}
            >
              {t.label}
              {'count' in t && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] tabular text-muted-foreground">
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {TABS.map((t) => {
        const Panel = t.panel;
        return (
          <div
            key={t.id}
            role="tabpanel"
            id={`${base}-panel-${t.id}`}
            aria-labelledby={`${base}-tab-${t.id}`}
            hidden={active !== t.id}
            className="min-h-[30rem]"
          >
            <Panel />
          </div>
        );
      })}
    </div>
  );
}
