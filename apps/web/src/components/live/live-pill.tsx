'use client';

import type { LivePresence } from '@clicklore/protocol/api';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { clientApi } from '@/lib/client-api';
import { cn } from '@/lib/utils';

const POLL_MS = 15_000;

/** "Live · 3 active now" link to the Live page; polls the cheap presence endpoint. */
export function LivePill({ projectId }: { projectId: number }) {
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      clientApi<{ presence: LivePresence[] }>(`/api/projects/${projectId}/live/presence`)
        .then((r) => {
          if (!cancelled) setActive(r.presence.length);
        })
        .catch(() => undefined);
    void load();
    const id = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [projectId]);

  const on = active !== null && active > 0;
  return (
    <Link
      href={`/p/${projectId}/live`}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-card px-2.5 text-xs text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
    >
      <span className="relative flex size-2">
        {on && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-usage opacity-60" />
        )}
        <span
          className={cn(
            'relative inline-flex size-2 rounded-full',
            on ? 'bg-usage' : 'bg-muted-foreground/40',
          )}
        />
      </span>
      Live
      <span className="text-foreground tabular">
        {active === null ? '·' : `${active} active now`}
      </span>
    </Link>
  );
}
