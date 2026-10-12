import { SearchX } from 'lucide-react';
import Link from 'next/link';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <EmptyState
      icon={SearchX}
      className="mt-10"
      title="Not found"
      description="This element, person or session isn't in this project, or it has no data yet."
      action={
        <Button asChild size="sm" variant="outline">
          <Link href="/">Back to overview</Link>
        </Button>
      }
    />
  );
}
