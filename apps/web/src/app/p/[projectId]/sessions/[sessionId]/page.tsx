import type { SessionDetailResponse } from '@clicklore/protocol/api';
import { ChevronLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Stat } from '@/components/metrics';
import { PageHeader } from '@/components/page-header';
import { PersonName } from '@/components/person';
import { SessionEnvironment } from '@/components/session-meta';
import { Trail } from '@/components/trail';
import { apiFetch } from '@/lib/api';
import { formatCompact, formatDateTime, formatDuration } from '@/lib/format';
import type { ProjectPageProps } from '@/lib/params';

export const metadata: Metadata = { title: 'Session' };

export default async function SessionPage({ params }: ProjectPageProps<{ sessionId: string }>) {
  const { projectId, sessionId } = await params;
  const base = `/p/${projectId}`;
  const data = await apiFetch<SessionDetailResponse>(
    `/api/projects/${projectId}/sessions/${encodeURIComponent(decodeURIComponent(sessionId))}`,
  );
  const s = data.session;
  const personHref = `${base}/people/${encodeURIComponent(s.personId)}`;

  return (
    <>
      <Link
        href={personHref}
        className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-3.5" />
        Person
      </Link>
      <PageHeader
        title={`Session · ${formatDateTime(s.start)}`}
        description={<SessionEnvironment session={s} />}
        actions={
          <Link
            href={personHref}
            className="rounded-md border bg-card px-2.5 py-1.5 text-[13px] hover:bg-muted/50"
          >
            <PersonName personId={s.personId} userId={s.userId} />
          </Link>
        }
      />
      <section className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4">
        {[
          { label: 'Duration', value: formatDuration(s.durationMs) },
          { label: 'Pages', value: formatCompact(s.pages) },
          { label: 'Clicks', value: formatCompact(s.clicks) },
          {
            label: 'Friction',
            value: (
              <span className={s.friction > 0 ? 'text-friction' : undefined}>
                {formatCompact(s.friction)}
              </span>
            ),
          },
        ].map((m) => (
          <div key={m.label} className="bg-card px-4 py-3">
            <Stat label={m.label} value={m.value} />
          </div>
        ))}
      </section>
      <div className="max-w-3xl">
        <Trail
          events={data.events}
          start={s.start}
          featureHref={(id) => `${base}/features/${id}`}
        />
      </div>
    </>
  );
}
