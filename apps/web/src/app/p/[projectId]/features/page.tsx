import { ELEMENT_KINDS } from '@clicklore/protocol';
import type {
  ElementFilter,
  ElementKind,
  ElementSort,
  ElementsQuery,
  PagesResponse,
  RangedElementsResponse,
  RangeQuery,
} from '@clicklore/protocol/api';
import { MousePointerClick } from 'lucide-react';
import type { Metadata } from 'next';
import { DataTableCard, RowLink } from '@/components/data-table';
import { ElementCell } from '@/components/element-meta';
import { EmptyState } from '@/components/empty-state';
import { FrictionBadge } from '@/components/friction-badge';
import { Sparkline, UsageBar } from '@/components/metrics';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RouteChips } from '@/components/route-chips';
import { RangePicker } from '@/components/shell/range-picker';
import { SortHeader } from '@/components/sort-header';
import { TabLinks } from '@/components/tab-links';
import { TableToolbar } from '@/components/table-toolbar';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiFetch } from '@/lib/api';
import { formatCompact } from '@/lib/format';
import { getInsights } from '@/lib/insights';
import { first, hrefWith, intParam, type ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';
import { parseRange, rangeQuery } from '@/lib/range';

export const metadata: Metadata = { title: 'Features' };

const PAGE_SIZE = 50;
const FILTERS: ElementFilter[] = ['all', 'unused', 'friction'];
const SORTS: ElementSort[] = ['clicks', 'people', 'usage', 'friction', 'impressions'];

const FILTER_COPY: Record<ElementFilter, { label: string; empty: string }> = {
  all: { label: 'All', empty: 'No interactive elements recorded in this period.' },
  unused: {
    label: 'Unused',
    empty: 'No feature with a recorded impression or click had a usage rate below 5%.',
  },
  friction: { label: 'With friction', empty: 'No element caused friction in this period.' },
};

export default async function FeaturesPage({ params, searchParams }: ProjectPageProps) {
  const [{ projectId, base }, sp] = await Promise.all([getProjectContext(params), searchParams]);
  const range = parseRange(sp.range);
  const filter = (FILTERS.find((f) => f === first(sp.filter)) ?? 'all') as ElementFilter;
  const defaultSort: ElementSort =
    filter === 'unused' ? 'impressions' : filter === 'friction' ? 'friction' : 'clicks';
  const sort = (SORTS.find((s) => s === first(sp.sort)) ?? defaultSort) as ElementSort;
  const route = first(sp.route);
  const kindParam = first(sp.kind);
  const kind = ELEMENT_KINDS.find((k) => k === kindParam) as ElementKind | undefined;
  const q = first(sp.q);
  const area = first(sp.area);
  const offset = intParam(sp.offset, 0);
  const pathname = `${base}/features`;

  const [data, pages, insights] = await Promise.all([
    apiFetch<RangedElementsResponse>(`/api/projects/${projectId}/elements`, {
      query: {
        range,
        filter,
        sort,
        route,
        area,
        kind,
        q,
        limit: PAGE_SIZE,
        offset,
      } satisfies ElementsQuery,
    }),
    apiFetch<PagesResponse>(`/api/projects/${projectId}/pages`, {
      query: { range } satisfies RangeQuery,
    }),
    getInsights(projectId),
  ]);
  const rangeQs = rangeQuery(range);
  const sortProps = { current: sort, pathname, searchParams: sp };

  return (
    <>
      <PageHeader
        title="Features"
        description="Every button, link and field in your app, and how much people use it."
        actions={<RangePicker value={range} interval={data.range} />}
      />

      <TabLinks
        className="mb-4"
        tabs={FILTERS.map((f) => ({
          label: FILTER_COPY[f].label,
          href: hrefWith(pathname, sp, {
            filter: f === 'all' ? null : f,
            offset: null,
            sort: null,
          }),
          active: f === filter,
        }))}
      />

      <TableToolbar
        className="mb-3"
        searchPlaceholder="Search label, component or file…"
        filters={[
          {
            param: 'route',
            label: 'Pages',
            options: pages.rows.map((p) => ({ value: p.route, label: p.route })),
          },
          {
            param: 'kind',
            label: 'Kinds',
            options: ELEMENT_KINDS.map((k) => ({ value: k, label: k })),
          },
          ...(insights.areas.length > 0
            ? [
                {
                  param: 'area',
                  label: 'Areas',
                  options: insights.areas.map((a) => ({ value: a.area, label: a.area })),
                },
              ]
            : []),
        ]}
      />

      {data.rows.length === 0 ? (
        <EmptyState
          icon={MousePointerClick}
          title={q || route || kind || area ? 'No matching elements' : 'Nothing here yet'}
          description={
            q || route || kind || area
              ? 'Try a different search or filter.'
              : FILTER_COPY[filter].empty
          }
        />
      ) : (
        <DataTableCard>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[38%] min-w-72">Element</TableHead>
              <TableHead className="hidden xl:table-cell">Pages</TableHead>
              <TableHead className="text-right">
                <SortHeader label="Clicks" value="clicks" {...sortProps} />
              </TableHead>
              <TableHead className="text-right">
                <SortHeader label="Clickers" value="people" {...sortProps} />
              </TableHead>
              <TableHead
                className="hidden text-right lg:table-cell"
                title="People with a recorded impression. Sorts by impression count."
              >
                <SortHeader label="Viewers" value="impressions" {...sortProps} />
              </TableHead>
              <TableHead title="Share of people with an impression or click who clicked">
                <SortHeader label="Usage" value="usage" {...sortProps} />
              </TableHead>
              <TableHead>
                <SortHeader label="Friction" value="friction" {...sortProps} />
              </TableHead>
              <TableHead
                className="hidden md:table-cell"
                title={`Clicks per complete UTC ${data.bucket}`}
              >
                Trend
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.map((row) => (
              <TableRow key={row.id} className="relative">
                <TableCell className="max-w-0">
                  <RowLink href={`${pathname}/${row.id}${rangeQs}`}>
                    <ElementCell element={row} area={insights.byId.get(row.id)?.area} />
                  </RowLink>
                </TableCell>
                <TableCell className="hidden max-w-56 xl:table-cell">
                  <RouteChips routes={row.routes} />
                </TableCell>
                <TableCell className="text-right font-medium tabular">
                  {formatCompact(row.clicks)}
                </TableCell>
                <TableCell className="text-right tabular">{formatCompact(row.people)}</TableCell>
                <TableCell className="hidden text-right text-muted-foreground tabular lg:table-cell">
                  {formatCompact(row.viewers)}
                </TableCell>
                <TableCell>
                  <UsageBar value={row.usageRate} />
                </TableCell>
                <TableCell>
                  <FrictionBadge friction={row.friction} total={row.frictionTotal} />
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <Sparkline
                    values={row.spark.filter((_, i) => !data.buckets[i]?.partial)}
                    tone={row.clicks === 0 ? 'muted' : 'ember'}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </DataTableCard>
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
