import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { formatInteger } from '@/lib/format';
import { hrefWith, type SearchParams } from '@/lib/params';

export function Pagination({
  pathname,
  searchParams,
  offset,
  limit,
  total,
  shown,
}: {
  pathname: string;
  searchParams: SearchParams;
  offset: number;
  limit: number;
  total: number;
  shown: number;
}) {
  if (total <= limit && offset === 0) {
    return (
      <p className="px-1 pt-3 text-xs text-muted-foreground">
        {formatInteger(total)} {total === 1 ? 'row' : 'rows'}
      </p>
    );
  }
  const prev = Math.max(0, offset - limit);
  const next = offset + limit;
  return (
    <div className="flex items-center justify-between px-1 pt-3 text-xs text-muted-foreground">
      <span className="tabular">
        {formatInteger(offset + 1)}–{formatInteger(offset + shown)} of {formatInteger(total)}
      </span>
      <div className="flex gap-1">
        <Button
          asChild={offset > 0}
          variant="outline"
          size="icon-sm"
          disabled={offset === 0}
          aria-label={offset > 0 ? undefined : 'Previous page'}
        >
          {offset > 0 ? (
            <Link
              href={hrefWith(pathname, searchParams, { offset: prev || null })}
              aria-label="Previous page"
            >
              <ChevronLeft />
            </Link>
          ) : (
            <span aria-hidden="true">
              <ChevronLeft />
            </span>
          )}
        </Button>
        <Button
          asChild={next < total}
          variant="outline"
          size="icon-sm"
          disabled={next >= total}
          aria-label={next < total ? undefined : 'Next page'}
        >
          {next < total ? (
            <Link href={hrefWith(pathname, searchParams, { offset: next })} aria-label="Next page">
              <ChevronRight />
            </Link>
          ) : (
            <span aria-hidden="true">
              <ChevronRight />
            </span>
          )}
        </Button>
      </div>
    </div>
  );
}
