import { FRICTION_TYPES } from '@clicklore/protocol';
import type { FrictionResponse, FrictionType } from '@clicklore/protocol/api';
import { ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FrictionChart } from '@/components/charts/friction-chart';
import {
  elementName,
  elementOrigin,
  FRICTION_COLORS,
  FRICTION_META,
} from '@/components/element-meta';
import { EmptyState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RangePicker } from '@/components/shell/range-picker';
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
import { first, hrefWith, type ProjectPageProps } from '@/lib/params';
import { parseRange } from '@/lib/range';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Friction' };

export default async function FrictionPage({ params, searchParams }: ProjectPageProps) {
  const [{ projectId }, sp] = await Promise.all([params, searchParams]);
  const range = parseRange(sp.range);
  const typeParam = first(sp.type);
  const type = FRICTION_TYPES.find((t) => t === typeParam) as FrictionType | undefined;
  const pathname = `/p/${projectId}/friction`;
  const base = `/p/${projectId}`;
  const rangeQs = range === '30d' ? '' : `?range=${range}`;

  const data = await apiFetch<FrictionResponse>(`/api/projects/${projectId}/friction`, {
    query: { range },
  });
  const issues = type ? data.issues.filter((i) => i.type === type) : data.issues;
  const total = FRICTION_TYPES.reduce((sum, t) => sum + data.totals[t], 0);

  return (
    <>
      <PageHeader
        title="Friction"
        description="Places where people struggled, ranked by how many people were affected."
        actions={<RangePicker value={range} />}
      />

      <section className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {FRICTION_TYPES.map((t) => {
          const meta = FRICTION_META[t];
          const Icon = meta.icon;
          const active = type === t;
          return (
            <Link
              key={t}
              href={hrefWith(pathname, sp, { type: active ? null : t })}
              scroll={false}
              aria-pressed={active}
              className={cn(
                'group rounded-lg border bg-card px-3 py-2.5 transition-colors hover:border-foreground/20',
                active && 'border-friction/50 ring-1 ring-friction/30',
              )}
            >
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="size-2 rounded-[2px]" style={{ background: FRICTION_COLORS[t] }} />
                {meta.label}
              </div>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-xl font-semibold tracking-tight tabular">
                  {formatCompact(data.totals[t])}
                </span>
                <Icon className="size-4 text-muted-foreground/60 group-hover:text-friction" />
              </div>
            </Link>
          );
        })}
      </section>

      {total === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No friction detected"
          description="No rage clicks, dead clicks, failing actions or slow responses in this period."
        />
      ) : (
        <>
          <section className="mb-5 rounded-lg border bg-card p-4">
            <h2 className="mb-3 text-[13px] font-medium">Friction over time</h2>
            <FrictionChart series={data.series} />
          </section>

          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[13px] font-medium">
              {type ? FRICTION_META[type].label : 'All issues'}
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                {issues.length}
              </span>
            </h2>
            {type && (
              <Link
                href={hrefWith(pathname, sp, { type: null })}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Clear filter
              </Link>
            )}
          </div>
          <div className="overflow-hidden rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[44%] min-w-80">Issue</TableHead>
                  <TableHead className="hidden lg:table-cell">Page</TableHead>
                  <TableHead className="text-right">People</TableHead>
                  <TableHead className="text-right">Events</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Last seen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {issues.map((issue) => {
                  const meta = FRICTION_META[issue.type];
                  const Icon = meta.icon;
                  const origin = elementOrigin(issue.element);
                  return (
                    <TableRow
                      key={`${issue.element.id}-${issue.type}-${issue.route}`}
                      className="relative"
                    >
                      <TableCell className="max-w-0">
                        <Link
                          href={`${base}/features/${issue.element.id}${rangeQs}`}
                          className="flex min-w-0 items-start gap-2.5 after:absolute after:inset-0 focus-visible:outline-none"
                        >
                          <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-friction-soft">
                            <Icon className="size-3.5 text-friction" />
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate">
                              <span className="font-medium">{meta.label}</span>
                              <span className="text-muted-foreground"> on </span>
                              <span className="font-medium">{elementName(issue.element)}</span>
                            </span>
                            <span className="block truncate font-mono text-[11px] text-muted-foreground">
                              {issue.detail ?? origin ?? meta.hint}
                            </span>
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell className="hidden max-w-48 truncate font-mono text-xs text-muted-foreground lg:table-cell">
                        {issue.route}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular">
                        {formatCompact(issue.people)}
                      </TableCell>
                      <TableCell className="text-right tabular text-muted-foreground">
                        {formatCompact(issue.count)}
                      </TableCell>
                      <TableCell className="hidden text-right text-xs text-muted-foreground md:table-cell">
                        {issue.sampleSessionId ? (
                          <Link
                            href={`${base}/sessions/${encodeURIComponent(issue.sampleSessionId)}`}
                            className="relative z-10 hover:text-foreground hover:underline"
                          >
                            {formatRelative(issue.lastSeen)}
                          </Link>
                        ) : (
                          formatRelative(issue.lastSeen)
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <p className="px-1 pt-3 text-xs text-muted-foreground">
            Click “last seen” to replay the trail of a session where the issue happened.
          </p>
        </>
      )}
    </>
  );
}
