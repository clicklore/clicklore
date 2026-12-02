'use client';

import { Search } from 'lucide-react';
import { useState } from 'react';
import {
  ElementCell,
  FrictionBadge,
  formatNumber,
  MagnitudeBar,
  Sparkline,
  UsageBar,
} from '@/components/element-meta';
import { cn } from '@/lib/utils';
import { FEATURES, type FeatureRow } from './data';

type Filter = 'all' | 'unused' | 'friction';

const usage = (r: FeatureRow) => r.clickers / Math.max(r.viewers, r.clickers);
const frictionTotal = (r: FeatureRow) => Object.values(r.friction).reduce((s, n) => s + n, 0);

const FILTERS: { id: Filter; label: string; test: (r: FeatureRow) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  // Same rule as the dashboard: a non-empty audience and usage under 5%.
  { id: 'unused', label: 'Unused', test: (r) => r.viewers > 0 && usage(r) < 0.05 },
  { id: 'friction', label: 'With friction', test: (r) => frictionTotal(r) > 0 },
];

const MAX_CLICKS = Math.max(...FEATURES.map((r) => r.clicks));

export function FeaturesPanel() {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const test = FILTERS.find((f) => f.id === filter)!.test;
  const rows = FEATURES.filter(
    (r) =>
      test(r) &&
      (!needle ||
        [r.element.label, r.element.component, r.element.source, r.element.track]
          .filter(Boolean)
          .some((s) => s!.toLowerCase().includes(needle))),
  );

  return (
    <div>
      <div className="flex flex-col gap-2 border-b px-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-4">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                '-mb-px inline-flex h-9 items-center gap-1.5 border-b-2 border-transparent text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground',
                filter === f.id && 'border-ember text-foreground',
              )}
            >
              {f.label}
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] tabular text-muted-foreground">
                {FEATURES.filter(f.test).length}
              </span>
            </button>
          ))}
        </div>
        <label className="relative mb-2 block sm:w-64">
          <span className="sr-only">Search label, component or file</span>
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search label, component or file…"
            className="h-8 w-full rounded-md border border-input bg-background pr-2 pl-8 text-[13px] shadow-xs placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-[13px]">
          <thead>
            <tr className="h-9 border-b text-left text-xs text-muted-foreground">
              <th className="w-[44%] pl-4 font-medium">Element</th>
              <th className="pr-4 text-right font-medium">Clicks</th>
              <th className="hidden pr-4 text-right font-medium sm:table-cell">Clickers</th>
              <th className="hidden pr-4 text-right font-medium lg:table-cell">Viewers</th>
              <th className="pr-4 font-medium" title="Share of people who saw it and clicked it">
                Saw → clicked
              </th>
              <th className="pr-4 font-medium">Friction</th>
              <th className="hidden pr-4 font-medium md:table-cell">Trend</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="relative h-12 border-b last:border-b-0">
                <td className="max-w-0 py-1.5 pl-4">
                  <MagnitudeBar value={r.clicks / MAX_CLICKS} />
                  <ElementCell element={r.element} className="relative" />
                </td>
                <td className="relative pr-4 text-right font-medium tabular">
                  {formatNumber(r.clicks)}
                </td>
                <td className="relative hidden pr-4 text-right tabular sm:table-cell">
                  {formatNumber(r.clickers)}
                </td>
                <td className="relative hidden pr-4 text-right text-muted-foreground tabular lg:table-cell">
                  {formatNumber(r.viewers)}
                </td>
                <td className="relative pr-4">
                  <UsageBar value={usage(r)} />
                </td>
                <td className="relative pr-4">
                  <FrictionBadge counts={r.friction} />
                </td>
                <td className="relative hidden pr-4 md:table-cell">
                  <Sparkline values={r.trend} />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-muted-foreground">
                  No element matches “{q}”. Search covers labels, components and file paths.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
