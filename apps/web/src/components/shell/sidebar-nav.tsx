'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { NAV_ITEMS } from './nav';

export function SidebarNav({
  projectId,
  onNavigate,
}: {
  projectId: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const range = useSearchParams().get('range');
  const base = `/p/${projectId}`;

  return (
    <nav aria-label="Project" className="flex flex-col gap-0.5">
      {NAV_ITEMS.map((item) => {
        const href = item.segment ? `${base}/${item.segment}` : base;
        const active = item.segment
          ? pathname === href ||
            pathname.startsWith(`${href}/`) ||
            (item.segment === 'people' && pathname.startsWith(`${base}/sessions`))
          : pathname === base;
        const Icon = item.icon;
        return (
          <Link
            key={item.label}
            href={item.ranged && range ? `${href}?range=${range}` : href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'group flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] font-medium text-sidebar-foreground/80 transition-colors',
              'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              'focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none',
              active && 'bg-sidebar-accent text-sidebar-accent-foreground',
            )}
          >
            <Icon
              className={cn(
                'size-4 text-muted-foreground transition-colors group-hover:text-foreground',
                active && 'text-ember',
              )}
              strokeWidth={active ? 2.2 : 1.8}
            />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
