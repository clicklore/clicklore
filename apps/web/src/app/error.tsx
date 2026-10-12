'use client';

import { RotateCw, ServerCrash } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';

/** Errors outside a project page's own boundary: the project layout (shell) or `/`. */
export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <EmptyState
        icon={ServerCrash}
        className="w-full max-w-md"
        title="Couldn't load Clicklore"
        description={
          <>
            The Clicklore API returned an error or is unreachable.
            {error.digest && (
              <span className="mt-1 block font-mono text-xs">ref {error.digest}</span>
            )}
          </>
        }
        action={
          <Button size="sm" variant="outline" onClick={reset}>
            <RotateCw />
            Try again
          </Button>
        }
      />
    </main>
  );
}
