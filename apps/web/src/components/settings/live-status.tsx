'use client';

import type { ProjectWithStatus } from '@clicklore/protocol/api';
import { CircleCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Ago } from '@/components/time';
import { clientApi } from '@/lib/client-api';
import { formatCompact } from '@/lib/format';

/** Polls the project until the first event arrives, then shows ingest health. */
export function LiveStatus({ initial }: { initial: ProjectWithStatus }) {
  const router = useRouter();
  const [project, setProject] = useState(initial);
  const waiting = !project.firstEventAt;

  useEffect(() => {
    const controller = new AbortController();
    const interval = waiting ? 2500 : 15_000;
    const id = setInterval(async () => {
      try {
        const next = await clientApi<ProjectWithStatus>(`/api/projects/${initial.id}`, {
          signal: controller.signal,
        });
        setProject(next);
        if (next.firstEventAt && waiting) router.refresh();
      } catch {
        // transient; keep polling
      }
    }, interval);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [initial.id, waiting, router]);

  if (waiting) {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-dashed px-4 py-3">
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-ember opacity-60" />
          <span className="relative inline-flex size-2.5 rounded-full bg-ember" />
        </span>
        <div className="text-[13px]">
          <p className="font-medium">Waiting for the first event…</p>
          <p className="text-muted-foreground">
            Install the snippet below and open your app. This updates live.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-lg border border-usage/30 bg-usage-soft/50 px-4 py-3">
      <CircleCheck className="size-4 text-usage" />
      <div className="text-[13px]">
        <p className="font-medium">Receiving events</p>
        <p className="text-muted-foreground">
          {formatCompact(project.eventsLast24h)} events in the last 24h · last one{' '}
          <Ago iso={project.lastEventAt} />
        </p>
      </div>
    </div>
  );
}
