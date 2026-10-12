'use client';

import type { AssistantThread } from '@clicklore/protocol/api';
import { MessageSquare, PanelLeft, Plus, Trash2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { clientApi } from '@/lib/client-api';
import { formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AssistantChat } from './chat';

/** Full-page assistant: thread list on the left, conversation on the right, `?thread=` in the URL. */
export function AskWorkspace({
  projectId,
  initialThreads,
}: {
  projectId: number;
  initialThreads: AssistantThread[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const threadId = searchParams.get('thread');
  const [threads, setThreads] = useState(initialThreads);
  const [listOpen, setListOpen] = useState(false);

  const selectThread = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(searchParams);
      if (id) params.set('thread', id);
      else params.delete('thread');
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      setListOpen(false);
    },
    [pathname, router, searchParams],
  );

  const onThread = useCallback(
    (thread: AssistantThread) => {
      setThreads((current) => [thread, ...current.filter((t) => t.id !== thread.id)]);
      if (thread.id !== threadId) selectThread(thread.id);
    },
    [selectThread, threadId],
  );

  async function remove(thread: AssistantThread) {
    try {
      await clientApi(
        `/api/projects/${projectId}/assistant/threads/${encodeURIComponent(thread.id)}`,
        { method: 'DELETE' },
      );
      setThreads((current) => current.filter((t) => t.id !== thread.id));
      if (thread.id === threadId) selectThread(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not delete the conversation.');
    }
  }

  return (
    <div className="flex h-[calc(100dvh-9.5rem)] min-h-[28rem] overflow-hidden rounded-lg border bg-card md:h-[calc(100dvh-8.5rem)]">
      <aside
        className={cn(
          'w-64 shrink-0 flex-col border-r bg-sidebar/60',
          listOpen
            ? 'absolute inset-y-0 left-0 z-20 flex shadow-lg md:static md:shadow-none'
            : 'hidden md:flex',
        )}
        aria-label="Conversations"
      >
        <div className="flex h-12 items-center justify-between gap-2 border-b px-3">
          <span className="text-[13px] font-medium">Conversations</span>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => selectThread(null)}
            aria-label="New chat"
          >
            <Plus />
          </Button>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {threads.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              Your conversations will appear here.
            </p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {threads.map((t) => (
                <li key={t.id} className="group relative">
                  <button
                    type="button"
                    onClick={() => selectThread(t.id)}
                    aria-current={t.id === threadId ? 'page' : undefined}
                    className={cn(
                      'flex w-full flex-col gap-0.5 rounded-md px-2.5 py-1.5 pr-8 text-left transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none',
                      t.id === threadId && 'bg-sidebar-accent',
                    )}
                  >
                    <span className="truncate text-[13px] text-foreground">
                      {t.title || 'New conversation'}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {formatRelative(t.updatedAt)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void remove(t)}
                    aria-label={`Delete “${t.title || 'conversation'}”`}
                    className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-background hover:text-friction focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
      </aside>

      <section className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b px-3 md:hidden">
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => setListOpen((o) => !o)}
            aria-label="Show conversations"
            aria-expanded={listOpen}
          >
            <PanelLeft />
          </Button>
          <span className="flex min-w-0 items-center gap-1.5 text-[13px]">
            <MessageSquare className="size-3.5 text-muted-foreground" />
            <span className="truncate">
              {threads.find((t) => t.id === threadId)?.title ?? 'New conversation'}
            </span>
          </span>
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            onClick={() => selectThread(null)}
            aria-label="New chat"
          >
            <Plus />
          </Button>
        </div>
        <div className="min-h-0 flex-1 px-4 pb-4">
          <AssistantChat projectId={projectId} threadId={threadId} onThread={onThread} autoFocus />
        </div>
      </section>
    </div>
  );
}
