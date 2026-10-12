'use client';

import { createContext, useContext, useSyncExternalStore } from 'react';
import {
  formatAgo,
  formatDate,
  formatDateTime,
  formatRelative,
  formatTime,
  type TimeZone,
} from '@/lib/format';
import { useHydrated } from '@/lib/use-hydrated';

/**
 * When the server rendered the page. Hydration formats relative times against it, so the first
 * client render matches the server's markup; the shared ticker takes over right after.
 */
const ServerNow = createContext(0);

export function ServerNowProvider({
  value,
  children,
}: {
  value: number;
  children: React.ReactNode;
}) {
  return <ServerNow value={value}>{children}</ServerNow>;
}

// One interval for every relative time on the page, running only while something subscribes.
const TICK_MS = 1000;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  timer ??= setInterval(() => {
    for (const l of listeners) l();
  }, TICK_MS);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** The current time in whole ticks, so repeated reads within a tick are equal. */
function tickNow(): number {
  return Math.floor(Date.now() / TICK_MS) * TICK_MS;
}

/** Current time, updated every second by the shared ticker. Use it in small leaf components. */
export function useNow(): number {
  const serverNow = useContext(ServerNow);
  return useSyncExternalStore(subscribe, tickNow, () => serverNow);
}

/**
 * Relative time that keeps itself current: "5 min. ago" (or "12s ago" when `compact`), with the
 * absolute local time on hover. Only re-renders when its label changes.
 */
export function Ago({
  iso,
  compact = false,
  className,
}: {
  iso: string | null | undefined;
  compact?: boolean;
  className?: string;
}) {
  const serverNow = useContext(ServerNow);
  const hydrated = useHydrated();
  const label = useSyncExternalStore(
    subscribe,
    () => (compact ? formatAgo(iso, tickNow()) : formatRelative(iso, tickNow())),
    () => (compact ? formatAgo(iso, serverNow) : formatRelative(iso, serverNow, 'UTC')),
  );
  if (!iso) return <span className={className}>{label}</span>;
  return (
    <time
      dateTime={iso}
      title={hydrated ? formatDateTime(iso) : undefined}
      className={className}
      suppressHydrationWarning
    >
      {label}
    </time>
  );
}

const ABSOLUTE: Record<'datetime' | 'date' | 'time', (iso: string, zone: TimeZone) => string> = {
  datetime: formatDateTime,
  date: formatDate,
  time: formatTime,
};

/**
 * An absolute time in the browser's time zone. Server components can't know it, so the server
 * render (and hydration) show UTC and the client switches to local time right after. With
 * `children`, those are shown and the time goes into the hover title instead.
 */
export function LocalTime({
  iso,
  format = 'datetime',
  className,
  children,
}: {
  iso: string;
  format?: keyof typeof ABSOLUTE;
  className?: string;
  children?: React.ReactNode;
}) {
  const text = ABSOLUTE[format](iso, useHydrated() ? 'local' : 'UTC');
  if (children !== undefined) {
    return (
      <time dateTime={iso} title={text} className={className}>
        {children}
      </time>
    );
  }
  return (
    <time dateTime={iso} className={className} suppressHydrationWarning>
      {text}
    </time>
  );
}
