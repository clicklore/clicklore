'use client';

import { setRoute } from '@clicklore/browser';
import { useParams, usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { ClickloreProvider, type ClickloreProviderProps } from './provider';
import { templateFromParams } from './route';

/** Reports Next.js route templates (`/projects/[id]`) instead of raw paths. */
export function ClickloreNextRoutes(): null {
  const pathname = usePathname();
  const params = useParams();
  const template = pathname ? templateFromParams(pathname, params) : null;
  useEffect(() => {
    if (template) setRoute(template);
  }, [template]);
  return null;
}

/**
 * Drop-in for the Next.js App Router root layout:
 *
 *   <Clicklore projectKey="cl_…" host="https://…">{children}</Clicklore>
 */
export function Clicklore({ children, ...props }: ClickloreProviderProps) {
  return (
    <ClickloreProvider {...props}>
      <ClickloreNextRoutes />
      {children}
    </ClickloreProvider>
  );
}

export { templateFromParams };
