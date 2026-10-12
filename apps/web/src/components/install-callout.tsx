import { ArrowRight, Radio } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export function InstallCallout({ projectId }: { projectId: number }) {
  return (
    <div className="mb-5 flex flex-col gap-3 rounded-lg border border-ember/30 bg-ember-soft/60 p-4 sm:flex-row sm:items-center">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-ember/15">
        <Radio className="size-4 text-ember-strong dark:text-ember" />
      </span>
      <div className="flex-1">
        <p className="text-sm font-medium">No events yet</p>
        <p className="text-sm text-muted-foreground">
          Add the Clicklore snippet to your app. Clicks, feature usage and friction show up within
          seconds.
        </p>
      </div>
      <Button asChild size="sm">
        <Link href={`/p/${projectId}/settings`}>
          Install snippet
          <ArrowRight />
        </Link>
      </Button>
    </div>
  );
}
