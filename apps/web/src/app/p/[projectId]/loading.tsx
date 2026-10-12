import { Skeleton } from '@/components/ui/skeleton';

/** Shared by every project page, so it only sketches what they all have: a header and content. */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading">
      <div className="mb-5 flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-72 max-w-[60vw]" />
        </div>
        <Skeleton className="hidden h-8 w-44 sm:block" />
      </div>
      <Skeleton className="h-[420px] w-full rounded-lg" />
    </div>
  );
}
