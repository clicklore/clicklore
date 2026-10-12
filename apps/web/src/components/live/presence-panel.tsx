'use client';

import type { LivePresence } from '@clicklore/protocol/api';
import Link from 'next/link';
import { PersonAvatar } from '@/components/person';
import { formatCompact } from '@/lib/format';
import { actorName } from './sentence';
import { ago } from './use-now';

export function PresencePanel({
  presence,
  projectId,
  now,
}: {
  presence: LivePresence[];
  projectId: number;
  now: number;
}) {
  return (
    <section className="rounded-lg border bg-card">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-[13px] font-medium">Active now</h2>
        <span className="text-xs text-muted-foreground tabular">
          {presence.length === 1 ? '1 session' : `${formatCompact(presence.length)} sessions`}
        </span>
      </header>
      {presence.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">
          Nobody has been active in the last 5 minutes.
        </p>
      ) : (
        <ul className="max-h-[560px] overflow-y-auto">
          {presence.map((p) => (
            <li key={p.sessionId} className="relative border-b last:border-b-0 hover:bg-muted/40">
              <div className="flex items-start gap-2.5 px-4 py-2.5">
                <PersonAvatar seed={actorName(p)} identified={p.userId !== null} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/p/${projectId}/sessions/${p.sessionId}`}
                      className="truncate text-[13px] font-medium after:absolute after:inset-0"
                    >
                      {actorName(p)}
                    </Link>
                    <span className="shrink-0 text-[11px] text-muted-foreground tabular">
                      {ago(p.lastTs, now)}
                    </span>
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="shrink-0 rounded border bg-background px-1 font-mono">
                      {p.route}
                    </span>
                    {p.lastAction && <span className="truncate">{p.lastAction}</span>}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
