import type { InputValuesResponse } from '@clicklore/protocol/api';
import { ChevronLeft, Search } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CopyButton } from '@/components/copy-button';
import { elementName, KindIcon } from '@/components/element-meta';
import { EmptyState } from '@/components/empty-state';
import { InputThemes } from '@/components/inputs/input-themes';
import { PageHeader } from '@/components/page-header';
import { Pagination } from '@/components/pagination';
import { RangePicker } from '@/components/shell/range-picker';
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
import { first, intParam, type ProjectPageProps } from '@/lib/params';
import { parseRange } from '@/lib/range';

export const metadata: Metadata = { title: 'Input' };

const PAGE_SIZE = 50;

export default async function InputPage({
  params,
  searchParams,
}: ProjectPageProps<{ elementId: string }>) {
  const [{ projectId, elementId }, sp] = await Promise.all([params, searchParams]);
  const range = parseRange(sp.range);
  const q = first(sp.q);
  const offset = intParam(sp.offset, 0);
  const pathname = `/p/${projectId}/inputs/${elementId}`;
  const rangeQs = range === '30d' ? '' : `?range=${range}`;

  const data = await apiFetch<InputValuesResponse>(
    `/api/projects/${projectId}/inputs/${encodeURIComponent(elementId)}`,
    { query: { range, q, limit: PAGE_SIZE, offset } },
  );
  const el = data.element;
  const maxCount = Math.max(1, ...data.values.map((v) => v.count));

  return (
    <>
      <Link
        href={`/p/${projectId}/inputs${rangeQs}`}
        className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-3.5" />
        Inputs
      </Link>
      <PageHeader
        title={
          <span className="flex items-center gap-2.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-md border bg-card">
              <KindIcon kind={el.kind} className="size-4" />
            </span>
            <span className="truncate">{elementName(el)}</span>
          </span>
        }
        description={
          el.source ? (
            <span className="inline-flex min-w-0 items-center gap-1 font-mono text-xs">
              {el.component && <span className="text-foreground">{el.component}</span>}
              <span className="truncate">{el.source}</span>
              <CopyButton value={el.source} label="Copy source path" />
            </span>
          ) : (
            el.selector && <span className="font-mono text-xs">{el.selector}</span>
          )
        }
        actions={<RangePicker value={range} />}
      />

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
            <div className="overflow-hidden rounded-lg border bg-card">
              <Table>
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
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-1.5 left-1 rounded-[4px] bg-ember/8"
                          style={{ width: `calc(${(v.count / maxCount) * 100}% - 8px)` }}
                        />
                        <span className="relative block truncate" title={v.value}>
                          {v.value}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-medium tabular">
                        {formatCompact(v.count)}
                      </TableCell>
                      <TableCell className="text-right tabular">
                        {formatCompact(v.people)}
                      </TableCell>
                      <TableCell className="hidden text-right text-xs text-muted-foreground sm:table-cell">
                        {formatRelative(v.lastSeen)}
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
            shown={data.values.length}
          />
        </div>
        <InputThemes
          projectId={projectId}
          elementId={elementId}
          range={range}
          disabled={data.total === 0}
        />
      </div>
    </>
  );
}
