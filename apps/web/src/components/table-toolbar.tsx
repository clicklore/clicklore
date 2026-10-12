'use client';

import { Search, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

const ALL = '__all__';

export interface FilterDef {
  param: string;
  label: string;
  options: { value: string; label: string }[];
}

/** URL-driven search + select filters for server-rendered tables. */
export function TableToolbar({
  searchPlaceholder = 'Search…',
  filters = [],
  className,
  children,
}: {
  searchPlaceholder?: string;
  filters?: FilterDef[];
  className?: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const urlQuery = searchParams.get('q') ?? '';
  const [query, setQuery] = useState(urlQuery);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * The params we last navigated to. The URL only catches up once a navigation commits, so a
   * debounced search firing right after a filter change builds on this, not on a stale render.
   */
  const latest = useRef(new URLSearchParams(searchParams));
  /** the `q` we sent ourselves, so its echo from the URL doesn't overwrite newer typing */
  const sentQuery = useRef<string | null>(null);

  useEffect(() => {
    latest.current = new URLSearchParams(searchParams);
  }, [searchParams]);

  // Back/forward or a link changed `?q=`: show it, and drop a search that hasn't fired yet.
  useEffect(() => {
    if (urlQuery === sentQuery.current) return;
    sentQuery.current = null;
    if (timer.current) clearTimeout(timer.current);
    setQuery(urlQuery);
  }, [urlQuery]);

  function update(changes: Record<string, string | null>) {
    const params = new URLSearchParams(latest.current);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '') params.delete(key);
      else params.set(key, value);
    }
    params.delete('offset');
    latest.current = params;
    const qs = params.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function onQueryChange(value: string) {
    setQuery(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      sentQuery.current = value.trim();
      update({ q: value.trim() || null });
    }, 250);
  }

  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <div className="relative w-full sm:w-72">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label="Search"
          className={cn('h-8 pr-7 pl-8 text-[13px]', pending && 'opacity-80')}
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            aria-label="Clear search"
            className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      {filters.map((f) => (
        <Select
          key={f.param}
          value={searchParams.get(f.param) ?? ALL}
          onValueChange={(v) => update({ [f.param]: v === ALL ? null : v })}
        >
          <SelectTrigger size="sm" className="h-8 min-w-36 text-[13px]" aria-label={f.label}>
            <SelectValue placeholder={f.label} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All {f.label.toLowerCase()}</SelectItem>
            {f.options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      {children}
    </div>
  );
}
