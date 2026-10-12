'use client';

import type { InputThemesResponse, Range } from '@clicklore/protocol/api';
import { CircleAlert, RotateCcw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Ago } from '@/components/time';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { clientApi } from '@/lib/client-api';
import { formatCompact } from '@/lib/format';

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: InputThemesResponse }
  | { status: 'error'; message: string };

/** "Organize with AI": groups a field's captured values into themes (generated server-side, cached). */
export function InputThemes({
  projectId,
  elementId,
  range,
  disabled,
}: {
  projectId: number;
  elementId: string;
  range: Range;
  disabled: boolean;
}) {
  const [state, setState] = useState<State>({ status: 'idle' });

  async function organize() {
    setState({ status: 'loading' });
    try {
      const data = await clientApi<InputThemesResponse>(
        `/api/projects/${projectId}/inputs/${encodeURIComponent(elementId)}/themes?range=${range}`,
        { method: 'POST' },
      );
      setState({ status: 'ready', data });
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'Could not organize the values.',
      });
    }
  }

  return (
    <section className="rounded-lg border bg-card">
      <header className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b px-4 py-2">
        <div>
          <h2 className="text-[13px] font-medium">Themes</h2>
          <p className="text-[11px] text-muted-foreground">
            What people are trying to say, grouped by AI.
          </p>
        </div>
        {state.status !== 'ready' && (
          <Button
            size="sm"
            onClick={() => void organize()}
            disabled={disabled || state.status === 'loading'}
          >
            {state.status === 'error' ? <RotateCcw /> : <Sparkles />}
            {state.status === 'loading'
              ? 'Organizing…'
              : state.status === 'error'
                ? 'Try again'
                : 'Organize with AI'}
          </Button>
        )}
      </header>
      <div className="p-4" aria-live="polite" aria-busy={state.status === 'loading'}>
        {state.status === 'idle' && (
          <p className="text-[13px] text-muted-foreground">
            {disabled
              ? 'Capture some values first. Themes need at least a few answers to work with.'
              : 'Group the values below into themes, with how often each comes up.'}
          </p>
        )}
        {state.status === 'loading' && (
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="space-y-2 rounded-md border p-3">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-5/6" />
                <Skeleton className="h-5 w-2/3" />
              </div>
            ))}
          </div>
        )}
        {state.status === 'error' && (
          <p className="flex items-center gap-2 text-[13px] text-friction">
            <CircleAlert className="size-4" />
            {state.message}
          </p>
        )}
        {state.status === 'ready' && <ThemeCards data={state.data} />}
      </div>
    </section>
  );
}

function ThemeCards({ data }: { data: InputThemesResponse }) {
  if (data.themes.length === 0) {
    return (
      <p className="text-[13px] text-muted-foreground">No clear themes in these values yet.</p>
    );
  }
  const max = Math.max(1, ...data.themes.map((t) => t.count));
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        {data.themes.map((theme) => (
          <article key={theme.name} className="relative overflow-hidden rounded-md border p-3">
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-0.5 bg-ember"
              style={{ opacity: 0.35 + 0.65 * (theme.count / max) }}
            />
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="truncate text-[13px] font-medium">{theme.name}</h3>
              <span className="shrink-0 text-xs tabular text-muted-foreground">
                {formatCompact(theme.count)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{theme.description}</p>
            <div className="mt-2 flex flex-wrap gap-1">
              {theme.examples.slice(0, 5).map((example) => (
                <span
                  key={example}
                  className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 text-[11px]"
                >
                  {example}
                </span>
              ))}
            </div>
          </article>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Generated <Ago iso={data.generatedAt} /> by {data.model.split('/').pop()} · themes refresh
        at most once an hour.
      </p>
    </>
  );
}
