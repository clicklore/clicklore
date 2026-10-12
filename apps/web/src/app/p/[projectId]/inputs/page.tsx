import type { InputsResponse, ProjectWithStatus } from '@clicklore/protocol/api';
import { CircleAlert } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ElementCell } from '@/components/element-meta';
import { EmptyState } from '@/components/empty-state';
import { CaptureHelp } from '@/components/inputs/capture-help';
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
import { apiFetch, apiFetchOptional, PUBLIC_API_URL } from '@/lib/api';
import { formatCompact, formatRelative } from '@/lib/format';
import type { ProjectPageProps } from '@/lib/params';
import { parseRange } from '@/lib/range';

export const metadata: Metadata = { title: 'Inputs' };

export default async function InputsPage({ params, searchParams }: ProjectPageProps) {
  const [{ projectId }, sp] = await Promise.all([params, searchParams]);
  const range = parseRange(sp.range);
  const pathname = `/p/${projectId}/inputs`;
  const rangeQs = range === '30d' ? '' : `?range=${range}`;

  const [project, data] = await Promise.all([
    apiFetch<ProjectWithStatus>(`/api/projects/${projectId}`),
    apiFetchOptional<InputsResponse>(`/api/projects/${projectId}/inputs`, { query: { range } }),
  ]);

  return (
    <>
      <PageHeader
        title="Inputs"
        description="What people type into your fields: searches, answers and filters."
        actions={<RangePicker value={range} />}
      />

      {data === null ? (
        <EmptyState
          icon={CircleAlert}
          title="Inputs couldn't be loaded"
          description="The Clicklore API didn't answer. Make sure it's running and up to date."
        />
      ) : data.rows.length === 0 ? (
        <CaptureHelp projectKey={project.key} host={PUBLIC_API_URL} />
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[32%] min-w-64">Field</TableHead>
                <TableHead className="hidden xl:table-cell">Pages</TableHead>
                <TableHead className="text-right">Values</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Distinct</TableHead>
                <TableHead className="hidden text-right md:table-cell">People</TableHead>
                <TableHead className="hidden lg:table-cell">Top values</TableHead>
                <TableHead className="text-right">Last seen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((row) => (
                <TableRow key={row.element.id} className="relative">
                  <TableCell className="max-w-0">
                    <Link
                      href={`${pathname}/${row.element.id}${rangeQs}`}
                      className="block after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
                    >
                      <ElementCell element={row.element} />
                    </Link>
                  </TableCell>
                  <TableCell className="hidden max-w-48 xl:table-cell">
                    <div className="flex min-w-0 items-center gap-1">
                      {row.routes.slice(0, 2).map((r) => (
                        <span
                          key={r}
                          className="truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                        >
                          {r}
                        </span>
                      ))}
                      {row.routes.length > 2 && (
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          +{row.routes.length - 2}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right font-medium tabular">
                    {formatCompact(row.values)}
                  </TableCell>
                  <TableCell className="hidden text-right tabular sm:table-cell">
                    {formatCompact(row.distinctValues)}
                  </TableCell>
                  <TableCell className="hidden text-right tabular md:table-cell">
                    {formatCompact(row.people)}
                  </TableCell>
                  <TableCell className="hidden max-w-80 lg:table-cell">
                    <div
                      className="flex min-w-0 flex-wrap gap-1 overflow-hidden"
                      style={{ maxHeight: '1.6rem' }}
                    >
                      {row.topValues.slice(0, 4).map((v) => (
                        <span
                          key={v.value}
                          className="inline-flex max-w-40 items-center gap-1 rounded border bg-background px-1.5 py-0.5 text-[11px]"
                        >
                          <span className="truncate">{v.value}</span>
                          <span className="shrink-0 text-muted-foreground tabular">{v.count}</span>
                        </span>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground">
                    {formatRelative(row.lastSeen)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
