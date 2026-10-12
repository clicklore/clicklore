import type { PersonDetailResponse, Range, RangeQuery } from '@clicklore/protocol/api';
import { History } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { cache } from 'react';
import { BackLink } from '@/components/back-link';
import { CopyButton } from '@/components/copy-button';
import { ElementCell } from '@/components/element-meta';
import { EmptyState } from '@/components/empty-state';
import { ListCard, ListRow } from '@/components/list-card';
import { StatStrip } from '@/components/metrics';
import { PageHeader } from '@/components/page-header';
import { PersonAvatar, personLabel } from '@/components/person';
import { SessionEnvironment } from '@/components/session-meta';
import { Ago, LocalTime } from '@/components/time';
import { Badge } from '@/components/ui/badge';
import { apiFetch } from '@/lib/api';
import { EMPTY, formatCompact, formatDuration } from '@/lib/format';
import type { ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';
import { parseRange, rangeQuery } from '@/lib/range';

type Props = ProjectPageProps<{ personId: string }>;

const getPerson = cache((projectId: number, personId: string, range: Range) =>
  apiFetch<PersonDetailResponse>(
    `/api/projects/${projectId}/people/${encodeURIComponent(personId)}`,
    { query: { range } satisfies RangeQuery },
  ),
);

async function load({ params, searchParams }: Props) {
  const [{ projectId, base }, { personId: rawId }, sp] = await Promise.all([
    getProjectContext(params),
    params,
    searchParams,
  ]);
  const range = parseRange(sp.range);
  const data = await getPerson(projectId, decodeURIComponent(rawId), range);
  return { base, range, data };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { person: p } = (await load(props)).data;
  return { title: personLabel(p.personId, p.userId, p.traits) };
}

export default async function PersonPage(props: Props) {
  const { base, range, data } = await load(props);
  const rangeQs = rangeQuery(range);
  const p = data.person;
  const label = personLabel(p.personId, p.userId, p.traits);
  const traits = Object.entries(p.traits).filter(([, v]) => v !== null && v !== '');
  const maxClicks = Math.max(1, ...data.topElements.map((e) => e.clicks));

  return (
    <>
      <BackLink href={`${base}/people${rangeQs}`}>People</BackLink>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <PersonAvatar seed={label} identified={p.userId !== null} className="size-8 text-sm" />
            <span className="truncate">{label}</span>
            {p.userId ? (
              <Badge variant="usage">Identified</Badge>
            ) : (
              <Badge variant="muted">Anonymous</Badge>
            )}
          </span>
        }
        description={
          <span className="inline-flex items-center gap-1 font-mono text-xs">
            {p.userId ?? p.personId}
            <CopyButton value={p.userId ?? p.personId} label="Copy id" />
          </span>
        }
      />

      <StatStrip
        className="sm:grid-cols-3 lg:grid-cols-6"
        stats={[
          { label: 'First seen', value: <Ago iso={p.firstSeen} /> },
          { label: 'Last seen', value: <Ago iso={p.lastSeen} /> },
          { label: 'Sessions', value: formatCompact(p.sessions) },
          { label: 'Events', value: formatCompact(p.events) },
          { label: 'Clicks', value: formatCompact(p.clicks) },
          {
            label: 'Friction',
            value: (
              <span className={p.friction > 0 ? 'text-friction' : undefined}>
                {formatCompact(p.friction)}
              </span>
            ),
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="min-w-0 lg:col-span-2">
          <h2 className="mb-2 text-[13px] font-medium">Sessions</h2>
          {data.sessions.length === 0 ? (
            <EmptyState icon={History} title="No sessions in this period" />
          ) : (
            <div className="overflow-hidden rounded-lg border bg-card">
              {data.sessions.map((s) => (
                <Link
                  key={s.id}
                  href={`${base}/sessions/${encodeURIComponent(s.id)}`}
                  className="flex items-center gap-4 border-b px-4 py-3 text-[13px] transition-colors last:border-b-0 hover:bg-muted/40"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <LocalTime iso={s.start} className="font-medium" />
                      <span className="text-xs text-muted-foreground">
                        · {formatDuration(s.durationMs)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex min-w-0 items-center gap-3">
                      <span className="truncate font-mono text-[11px] text-muted-foreground">
                        entered {s.entryRoute || EMPTY}
                      </span>
                      <SessionEnvironment session={s} />
                    </div>
                  </div>
                  <div className="hidden shrink-0 gap-5 text-right text-xs sm:flex">
                    <Metric label="pages" value={s.pages} />
                    <Metric label="clicks" value={s.clicks} />
                    <Metric label="friction" value={s.friction} danger />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-5">
          <ListCard title="Most used features" empty="No clicks yet.">
            {data.topElements.length > 0 &&
              data.topElements.map(({ element, clicks }) => (
                <ListRow
                  key={element.id}
                  href={`${base}/features/${element.id}${rangeQs}`}
                  bar={clicks / maxClicks}
                  value={formatCompact(clicks)}
                >
                  <ElementCell element={element} showOrigin={false} />
                </ListRow>
              ))}
          </ListCard>
          <section className="rounded-lg border bg-card">
            <h2 className="flex h-11 items-center border-b px-4 text-[13px] font-medium">Traits</h2>
            {traits.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground">
                No traits. Pass them to <code className="font-mono text-xs">identify()</code>.
              </p>
            ) : (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 p-4 text-[13px]">
                {traits.map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="truncate font-mono text-xs leading-5">{String(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Metric({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className="w-12">
      <div
        className={
          danger && value > 0 ? 'font-medium text-friction tabular' : 'font-medium tabular'
        }
      >
        {formatCompact(value)}
      </div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}
