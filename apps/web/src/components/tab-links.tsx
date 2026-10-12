import Link from 'next/link';
import { cn } from '@/lib/utils';

export interface TabLink {
  label: React.ReactNode;
  href: string;
  active: boolean;
  count?: React.ReactNode;
}

/** Underline-style tabs that navigate via links (server-rendered state). */
export function TabLinks({ tabs, className }: { tabs: TabLink[]; className?: string }) {
  return (
    <nav className={cn('flex items-center gap-4 border-b', className)}>
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          scroll={false}
          aria-current={t.active ? 'page' : undefined}
          className={cn(
            '-mb-px inline-flex h-9 items-center gap-1.5 border-b-2 border-transparent text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground',
            t.active && 'border-ember text-foreground',
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] tabular text-muted-foreground">
              {t.count}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
