import type { PeopleResponse, Scalar } from '@clicklore/protocol/api';
import { Users } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { PersonName } from '@/components/person';
import { RangePicker } from '@/components/shell/range-picker';
import { TabLinks } from '@/components/tab-links';
import { TableToolbar } from '@/components/table-toolbar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { apiFetch } from '@/lib/api';
import { formatCompact, formatRelative } from '@/lib/format';
import { first, hrefWith, intParam, type ProjectPageProps } from '@/lib/params';
import { parseRange } from '@/lib/range';

export const metadata: Metadata = { title: 'People' };

const PAGE_SIZE = 50;
const HIDDEN_TRAITS = new Set(['name', 'email']);

export default async function PeoplePage({ params, searchParams }: ProjectPageProps) {
  const [{ projectId }, sp] = await Promise.all([params, searchParams]);
  const range = parseRange(sp.range);
  const who = first(sp.who);
  const identified = who === 'identified' ? true : who === 'anonymous' ? false : undefined;
  const q = first(sp.q);
  const offset = intParam(sp.offset, 0);
  const pathname = `/p/${projectId}/people`;
  const rangeQs = range === '30d' ? '' : `?range=${range}`;

  const data = await apiFetch<PeopleResponse>(`/api/projects/${projectId}/people`, {
    query: { range, q, identified, limit: PAGE_SIZE, offset },
  });

  return (
    <>
      <PageHeader
        title="People"
        description="Everyone who used your app, signed in or anonymous."
        actions={<RangePicker value={range} />}
      />
      <TabLinks
        className="mb-4"
        tabs={[
          { label: 'Everyone', value: undefined },
          { label: 'Identified', value: 'identified' },
          { label: 'Anonymous', value: 'anonymous' },
        ].map((t) => ({
          label: t.label,
          href: hrefWith(pathname, sp, { who: t.value ?? null, offset: null }),
          active: who === t.value || (!t.value && who !== 'identified' && who !== 'anonymous'),
        }))}
      />
      <TableToolbar className="mb-3" searchPlaceholder="Search user id, email or trait…" />
      {data.rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title={q ? 'No matching people' : 'No people yet'}
          description={
            q
              ? 'Try another search.'
              : 'Call clicklore.identify(userId, { email, plan }) after login to see who is who.'
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[34%] min-w-64">Person</TableHead>
                <TableHead className="hidden lg:table-cell">Traits</TableHead>
                <TableHead className="text-right">Last seen</TableHead>
                <TableHead className="text-right">Sessions</TableHead>
                <TableHead className="text-right">Clicks</TableHead>
                <TableHead className="text-right">Friction</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((p) => (
                <TableRow key={p.personId} className="relative">
                  <TableCell className="max-w-0">
                    <Link
                      href={`${pathname}/${encodeURIComponent(p.personId)}${rangeQs}`}
                      className="block after:absolute after:inset-0 focus-visible:outline-none"
                    >
                      <PersonName personId={p.personId} userId={p.userId} traits={p.traits} />
                    </Link>
                  </TableCell>
                  <TableCell className="hidden max-w-64 lg:table-cell">
                    <TraitChips traits={p.traits} />
                  </TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground">
                    {formatRelative(p.lastSeen)}
                  </TableCell>
                  <TableCell className="text-right tabular">{formatCompact(p.sessions)}</TableCell>
                  <TableCell className="text-right font-medium tabular">
                    {formatCompact(p.clicks)}
                  </TableCell>
                  <TableCell className="text-right">
                    <span
                      className={
                        p.friction > 0
                          ? 'text-xs font-medium text-friction tabular'
                          : 'text-xs text-muted-foreground'
                      }
                    >
                      {p.friction > 0 ? formatCompact(p.friction) : '—'}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Pagination
        pathname={pathname}
        searchParams={sp}
        offset={offset}
        limit={PAGE_SIZE}
        total={data.total}
        shown={data.rows.length}
      />
    </>
  );
}

function TraitChips({ traits }: { traits: Record<string, Scalar> }) {
  const entries = Object.entries(traits).filter(
    ([k, v]) => !HIDDEN_TRAITS.has(k) && v !== null && v !== '',
  );
  if (entries.length === 0) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <div className="flex min-w-0 gap-1">
      {entries.slice(0, 3).map(([k, v]) => (
        <span
          key={k}
          className="truncate rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground"
        >
          {k}: <span className="text-foreground">{String(v)}</span>
        </span>
      ))}
    </div>
  );
}
