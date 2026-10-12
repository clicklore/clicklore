'use client';

import { RotateCw, ServerCrash } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';

export default function ProjectError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <EmptyState
      icon={ServerCrash}
      className="mt-10"
      title="Couldn't load this page"
      description={
        <>
          The Clicklore API returned an error or is unreachable.
          {error.digest && <span className="mt-1 block font-mono text-xs">ref {error.digest}</span>}
        </>
      }
      action={
        <Button size="sm" variant="outline" onClick={reset}>
          <RotateCw />
          Try again
        </Button>
      }
    />
  );
}
