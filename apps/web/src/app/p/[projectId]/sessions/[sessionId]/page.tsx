import type { SessionDetailResponse } from '@clicklore/protocol/api';
import type { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import { BackLink } from '@/components/back-link';
import { StatStrip } from '@/components/metrics';
import { PageHeader } from '@/components/page-header';
import { PersonName, personLabel } from '@/components/person';
import { SessionEnvironment } from '@/components/session-meta';
import { LocalTime } from '@/components/time';
import { Trail } from '@/components/trail';
import { apiFetch } from '@/lib/api';
import { formatCompact, formatDuration } from '@/lib/format';
import type { ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';

type Props = ProjectPageProps<{ sessionId: string }>;

const getSession = cache((projectId: number, sessionId: string) =>
  apiFetch<SessionDetailResponse>(
    `/api/projects/${projectId}/sessions/${encodeURIComponent(sessionId)}`,
  ),
);

async function load({ params }: Pick<Props, 'params'>) {
  const [{ projectId, base }, { sessionId }] = await Promise.all([
    getProjectContext(params),
    params,
  ]);
  return { base, data: await getSession(projectId, decodeURIComponent(sessionId)) };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { session: s } = (await load(props)).data;
  return { title: `Session of ${personLabel(s.personId, s.userId)}` };
}

export default async function SessionPage(props: Props) {
  const { base, data } = await load(props);
  const s = data.session;
  const personHref = `${base}/people/${encodeURIComponent(s.personId)}`;

  return (
    <>
      <BackLink href={personHref}>Person</BackLink>
      <PageHeader
        title={
          <>
            Session · <LocalTime iso={s.start} />
          </>
        }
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
      <StatStrip
        className="sm:grid-cols-4"
        stats={[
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
        ]}
      />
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
