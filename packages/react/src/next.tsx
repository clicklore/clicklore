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
  // Once per path, not per template: the SDK applies a template to the path it was set on, so
  // `/projects/1` -> `/projects/2` needs the same template again.
  useEffect(() => {
    if (pathname && template) setRoute(template);
  }, [pathname, template]);
  return null;
}

export interface ClickloreNextProps extends ClickloreProviderProps {
  /** Report App Router route templates. Default `true`; when off, the SDK guesses from the path. */
  trackRoutes?: boolean;
}

/**
 * Drop-in for the Next.js App Router root layout:
 *
 *   <Clicklore projectKey="cl_…" host="https://…">{children}</Clicklore>
 */
export function Clicklore({ children, trackRoutes = true, ...props }: ClickloreNextProps) {
  return (
    <ClickloreProvider {...props}>
      {trackRoutes && <ClickloreNextRoutes />}
      {children}
    </ClickloreProvider>
  );
}

export { templateFromParams };
