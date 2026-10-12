import { ArrowDown } from 'lucide-react';
import Link from 'next/link';
import { hrefWith, type SearchParams } from '@/lib/params';
import { cn } from '@/lib/utils';

/** Column header link that sorts (descending) by `value`. */
export function SortHeader({
  label,
  value,
  current,
  pathname,
  searchParams,
  className,
}: {
  label: string;
  value: string;
  current: string;
  pathname: string;
  searchParams: SearchParams;
  className?: string;
}) {
  const active = current === value;
  return (
    <Link
      href={hrefWith(pathname, searchParams, { sort: value, offset: null })}
      scroll={false}
      className={cn(
        'inline-flex items-center gap-1 transition-colors hover:text-foreground',
        active && 'text-foreground',
        className,
      )}
    >
      {label}
      {active && <ArrowDown className="size-3" />}
    </Link>
  );
}
