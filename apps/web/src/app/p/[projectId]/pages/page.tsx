import type { PageRow, PagesResponse, RangeQuery } from '@clicklore/protocol/api';
import { FileText } from 'lucide-react';
import type { Metadata } from 'next';
import { DataTableCard } from '@/components/data-table';
import { EmptyState } from '@/components/empty-state';
import { MagnitudeBar } from '@/components/list-card';
import { PageHeader } from '@/components/page-header';
import { RangePicker } from '@/components/shell/range-picker';
import { SortHeader } from '@/components/sort-header';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiFetch } from '@/lib/api';
import { EMPTY, formatCompact, formatDuration, formatInteger } from '@/lib/format';
import { first, type ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';
import { parseRange } from '@/lib/range';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Pages' };

const SORTS = {
  views: (r: PageRow) => r.views,
  visitors: (r: PageRow) => r.visitors,
  time: (r: PageRow) => r.avgDurationMs,
  scroll: (r: PageRow) => r.avgScrollDepth,
  quickBacks: (r: PageRow) => r.quickBacks,
  friction: (r: PageRow) => r.friction + r.errors,
} as const;
type SortKey = keyof typeof SORTS;

export default async function PagesPage({ params, searchParams }: ProjectPageProps) {
  const [{ projectId, base }, sp] = await Promise.all([getProjectContext(params), searchParams]);
  const range = parseRange(sp.range);
  const sortParam = first(sp.sort);
  const sort: SortKey = sortParam && sortParam in SORTS ? (sortParam as SortKey) : 'views';
  const pathname = `${base}/pages`;

  const data = await apiFetch<PagesResponse>(`/api/projects/${projectId}/pages`, {
    query: { range } satisfies RangeQuery,
  });
  const rows = [...data.rows].sort((a, b) => SORTS[sort](b) - SORTS[sort](a));
  const maxViews = Math.max(1, ...rows.map((r) => r.views));
  const sortProps = { current: sort, pathname, searchParams: sp };

  return (
    <>
      <PageHeader
        title="Pages"
        description="How long people stay on each page, how far they scroll and where they bail."
        actions={<RangePicker value={range} interval={data.range} />}
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No page views yet"
          description="Page views appear as soon as the SDK is installed."
        />
      ) : (
        <DataTableCard>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[34%] min-w-64">Route</TableHead>
              <TableHead className="text-right">
                <SortHeader label="Views" value="views" {...sortProps} />
              </TableHead>
              <TableHead className="text-right">
                <SortHeader label="Visitors" value="visitors" {...sortProps} />
              </TableHead>
              <TableHead className="text-right">
                <SortHeader label="Avg. time" value="time" {...sortProps} />
              </TableHead>
              <TableHead className="hidden text-right md:table-cell">
                <SortHeader label="Scroll" value="scroll" {...sortProps} />
              </TableHead>
              <TableHead className="hidden text-right lg:table-cell">
                <SortHeader label="Quick backs" value="quickBacks" {...sortProps} />
              </TableHead>
              <TableHead className="text-right">
                <SortHeader label="Issues" value="friction" {...sortProps} />
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.route}>
                <TableCell className="relative max-w-0">
                  <MagnitudeBar value={r.views / maxViews} tone="muted" />
                  <span className="relative block truncate font-mono text-xs">{r.route}</span>
                </TableCell>
                <TableCell className="text-right font-medium tabular">
                  {formatCompact(r.views)}
                </TableCell>
                <TableCell className="text-right tabular">{formatCompact(r.visitors)}</TableCell>
                <TableCell className="text-right tabular text-muted-foreground">
                  {r.avgDurationMs > 0 ? formatDuration(r.avgDurationMs) : EMPTY}
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <ScrollDepth value={r.avgScrollDepth} />
                </TableCell>
                <TableCell className="hidden text-right tabular text-muted-foreground lg:table-cell">
                  {formatCompact(r.quickBacks)}
                </TableCell>
                <TableCell className="text-right">
                  <IssueCount friction={r.friction} errors={r.errors} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </DataTableCard>
      )}
    </>
  );
}

function ScrollDepth({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="flex items-center justify-end gap-2">
      <div className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-chart-2" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-8 text-right text-xs tabular text-muted-foreground">{pct}%</span>
    </div>
  );
}

function IssueCount({ friction, errors }: { friction: number; errors: number }) {
  const total = friction + errors;
  return (
    <span
      title={`${formatInteger(friction)} friction events, ${formatInteger(errors)} errors`}
      className={cn(
        'text-xs tabular',
        total > 0 ? 'font-medium text-friction' : 'text-muted-foreground',
      )}
    >
      {total > 0 ? formatCompact(total) : EMPTY}
    </span>
  );
}
