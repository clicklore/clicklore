'use client';

import type { Range, RangeBounds } from '@clicklore/protocol/api';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { formatDateTime } from '@/lib/format';
import { DEFAULT_RANGE, RANGES } from '@/lib/range';
import { cn } from '@/lib/utils';

export function RangePicker({ value, interval }: { value: Range; interval?: RangeBounds }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  function select(range: Range) {
    const params = new URLSearchParams(searchParams);
    if (range === DEFAULT_RANGE) params.delete('range');
    else params.set('range', range);
    params.delete('offset');
    const qs = params.toString();
    startTransition(() => router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  const picker = (
    <fieldset
      className={cn(
        'inline-flex h-8 items-center rounded-md border bg-background p-0.5 shadow-xs',
        pending && 'opacity-70',
      )}
    >
      <legend className="sr-only">Time range</legend>
      {RANGES.map((r) => {
        const active = r.value === value;
        return (
          <button
            key={r.value}
            type="button"
            aria-pressed={active}
            onClick={() => select(r.value)}
            className={cn(
              'h-full rounded-[5px] px-2.5 text-xs font-medium tabular text-muted-foreground transition-colors',
              'hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
              active && 'bg-secondary text-foreground shadow-xs',
            )}
          >
            {r.label}
          </button>
        );
      })}
    </fieldset>
  );

  if (!interval) return picker;

  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      {picker}
      <span
        className="text-xs text-muted-foreground tabular"
        title={`${interval.from} to ${interval.to} (end exclusive)`}
      >
        {formatDateTime(interval.from, 'UTC')} – {formatDateTime(interval.to, 'UTC')} UTC
      </span>
    </div>
  );
}
