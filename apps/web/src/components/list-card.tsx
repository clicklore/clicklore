import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { Children } from 'react';
import { cn } from '@/lib/utils';

export function ListCard({
  title,
  href,
  hrefLabel = 'View all',
  children,
  className,
  empty,
}: {
  title: string;
  href?: string;
  hrefLabel?: string;
  children?: React.ReactNode;
  className?: string;
  empty?: React.ReactNode;
}) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-lg border bg-card', className)}>
      <header className="flex h-11 items-center justify-between border-b px-4">
        <h2 className="text-[13px] font-medium">{title}</h2>
        {href && (
          <Link
            href={href}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {hrefLabel}
            <ArrowRight className="size-3" />
          </Link>
        )}
      </header>
      <div className="flex-1">
        {Children.toArray(children).length > 0 ? (
          children
        ) : (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">{empty}</div>
        )}
      </div>
    </section>
  );
}

const BAR_TONES = {
  ember: 'bg-ember/8',
  friction: 'bg-friction/7',
  muted: 'bg-muted/80',
} as const;

/**
 * The faint bar behind a list row or table cell showing its share of the largest value (0-1).
 * The parent must be `relative`; `className` adjusts the vertical inset.
 */
export function MagnitudeBar({
  value,
  tone = 'ember',
  className = 'inset-y-1',
}: {
  value: number;
  tone?: keyof typeof BAR_TONES;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('absolute left-1 rounded-[4px]', BAR_TONES[tone], className)}
      style={{ width: `calc(${Math.max(0, Math.min(1, value)) * 100}% - 8px)` }}
    />
  );
}

/** A row in a ListCard. Renders as a link when href is given; `bar` (0-1) draws a subtle magnitude bar. */
export function ListRow({
  href,
  children,
  value,
  bar,
  tone = 'ember',
}: {
  href?: string;
  children: React.ReactNode;
  value?: React.ReactNode;
  bar?: number;
  tone?: keyof typeof BAR_TONES;
}) {
  const content = (
    <>
      {bar !== undefined && <MagnitudeBar value={bar} tone={tone} />}
      <span className="relative min-w-0 flex-1">{children}</span>
      {value !== undefined && (
        <span className="relative shrink-0 text-[13px] font-medium tabular">{value}</span>
      )}
    </>
  );
  const className =
    'relative flex min-h-11 items-center gap-3 px-4 py-1.5 text-[13px] border-b last:border-b-0';
  return href ? (
    <Link href={href} className={cn(className, 'transition-colors hover:bg-muted/40')}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}
