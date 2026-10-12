import type { InputValuesResponse, Range } from '@clicklore/protocol/api';
import { Search } from 'lucide-react';
import type { Metadata } from 'next';
import { cache } from 'react';
import { BackLink } from '@/components/back-link';
import { DataTableCard } from '@/components/data-table';
import { ElementHeader } from '@/components/element-header';
import { elementName } from '@/components/element-meta';
import { EmptyState } from '@/components/empty-state';
import { InputThemes } from '@/components/inputs/input-themes';
import { MagnitudeBar } from '@/components/list-card';
import { Pagination } from '@/components/pagination';
import { RangePicker } from '@/components/shell/range-picker';
import { TableToolbar } from '@/components/table-toolbar';
import { Ago } from '@/components/time';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiFetch } from '@/lib/api';
import { formatCompact } from '@/lib/format';
import { first, intParam, type ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';
import { parseRange, rangeQuery } from '@/lib/range';

const PAGE_SIZE = 50;

type Props = ProjectPageProps<{ elementId: string }>;

const getValues = cache(
  (projectId: number, elementId: string, range: Range, q: string | undefined, offset: number) =>
    apiFetch<InputValuesResponse>(
      `/api/projects/${projectId}/inputs/${encodeURIComponent(elementId)}`,
      { query: { range, q, limit: PAGE_SIZE, offset } },
    ),
);

async function load({ params, searchParams }: Props) {
  const [{ projectId, base }, { elementId }, sp] = await Promise.all([
    getProjectContext(params),
    params,
    searchParams,
  ]);
  const range = parseRange(sp.range);
  const q = first(sp.q);
  const offset = intParam(sp.offset, 0);
  const data = await getValues(projectId, elementId, range, q, offset);
  return { projectId, base, elementId, sp, range, q, offset, data };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { data } = await load(props);
  return { title: elementName(data.element) };
}

export default async function InputPage(props: Props) {
  const { projectId, base, elementId, sp, range, q, offset, data } = await load(props);
  const pathname = `${base}/inputs/${elementId}`;
  const el = data.element;
  const maxCount = Math.max(1, ...data.values.map((v) => v.count));

  return (
    <>
      <BackLink href={`${base}/inputs${rangeQuery(range)}`}>Inputs</BackLink>
      <ElementHeader element={el} actions={<RangePicker value={range} />} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <TableToolbar className="mb-3" searchPlaceholder="Search values…" />
          {data.values.length === 0 ? (
            <EmptyState
              icon={Search}
              title={q ? 'No matching values' : 'No values in this period'}
              description={
                q
                  ? 'Try a different search.'
                  : 'Try a longer range or check back after more visits.'
              }
            />
          ) : (
            <DataTableCard>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-[60%]">Value</TableHead>
                  <TableHead className="text-right">Count</TableHead>
                  <TableHead className="text-right">People</TableHead>
                  <TableHead className="hidden text-right sm:table-cell">Last seen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.values.map((v) => (
                  <TableRow key={v.value}>
                    <TableCell className="relative max-w-0">
                      <MagnitudeBar value={v.count / maxCount} className="inset-y-1.5" />
                      <span className="relative block truncate" title={v.value}>
                        {v.value}
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular">
                      {formatCompact(v.count)}
                    </TableCell>
                    <TableCell className="text-right tabular">{formatCompact(v.people)}</TableCell>
                    <TableCell className="hidden text-right text-xs text-muted-foreground sm:table-cell">
                      <Ago iso={v.lastSeen} />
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
            shown={data.values.length}
          />
        </div>
        <InputThemes
          // Themes belong to one range: start over when it changes.
          key={range}
          projectId={projectId}
          elementId={elementId}
          range={range}
          disabled={data.total === 0}
        />
      </div>
    </>
  );
}
