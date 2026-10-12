import Link from 'next/link';
import { Table } from '@/components/ui/table';
import { cn } from '@/lib/utils';

/** A server-rendered table in a card. */
export function DataTableCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <Table>{children}</Table>
    </div>
  );
}

/**
 * The link in a row's first cell; it stretches over the whole row (the `TableRow` needs
 * `relative`), so the entire row is clickable, with a visible focus ring for keyboard users.
 */
export function RowLink({
  href,
  className = 'block',
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset',
        className,
      )}
    >
      {children}
    </Link>
  );
}
