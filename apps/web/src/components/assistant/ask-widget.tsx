'use client';

import type {
  AiStatusResponse,
  AssistantThread,
  AssistantThreadsResponse,
} from '@clicklore/protocol/api';
import { Maximize2, Plus, Sparkles, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useShortcutHint } from '@/components/shell/shortcut';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { clientApi } from '@/lib/client-api';
import { cn } from '@/lib/utils';
import { AiDisabled } from './ai-disabled';

/** The chat (with the markdown renderer) is only downloaded once the panel is first opened. */
const AssistantChat = dynamic(() => import('./chat').then((m) => m.AssistantChat), {
  ssr: false,
  loading: () => <ChatLoading />,
});

/** Next's dev indicator sits bottom-right in development; keep clear of it. */
const DEV = process.env.NODE_ENV === 'development';

type Load = { state: 'loading' } | { state: 'ready'; status: AiStatusResponse | null };

export const ASK_WIDGET_TOGGLE = 'clicklore:toggle-ask';

/**
 * Floating "Ask AI" button + slide-over chat on every project page except the full Ask page.
 * ⌘J / Ctrl+J toggles.
 */
export function AskWidget({ projectId }: { projectId: number }) {
  const pathname = usePathname();
  const onAskPage = pathname === `/p/${projectId}/ask`;
  const [open, setOpen] = useState(false);
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [threadId, setThreadId] = useState<string | null>(null);
  /** bumped by "New chat" so the conversation always starts over */
  const [chatKey, setChatKey] = useState(0);
  const hint = useShortcutHint('J');

  useEffect(() => {
    if (onAskPage) return;
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'j' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((o) => !o);
      }
    }
    const onToggle = () => setOpen((o) => !o);
    document.addEventListener('keydown', onKey);
    window.addEventListener(ASK_WIDGET_TOGGLE, onToggle);
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener(ASK_WIDGET_TOGGLE, onToggle);
    };
  }, [onAskPage]);

  // Status and the latest thread are loaded on first open, then kept for the session.
  useEffect(() => {
    if (!open || load.state === 'ready') return;
    let cancelled = false;
    Promise.all([
      clientApi<AiStatusResponse>(`/api/projects/${projectId}/ai/status`).catch(() => null),
      clientApi<AssistantThreadsResponse>(`/api/projects/${projectId}/assistant/threads`).catch(
        () => null,
      ),
    ]).then(([status, threads]) => {
      if (cancelled) return;
      setThreadId(threads?.threads[0]?.id ?? null);
      setLoad({ state: 'ready', status });
    });
    return () => {
      cancelled = true;
    };
  }, [open, load.state, projectId]);

  const onThread = useCallback((thread: AssistantThread) => setThreadId(thread.id), []);
  const onThreadDiscarded = useCallback(
    (id: string) => setThreadId((current) => (current === id ? null : current)),
    [],
  );

  if (onAskPage) return null;

  const fullPageHref = `/p/${projectId}/ask${threadId ? `?thread=${encodeURIComponent(threadId)}` : ''}`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask AI"
        aria-keyshortcuts="Meta+J Control+J"
        className={cn(
          'fixed bottom-5 z-40 inline-flex h-9 items-center gap-2 rounded-full border bg-card pr-3 pl-2.5 text-[13px] font-medium shadow-md transition-all hover:border-ember/50 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          DEV ? 'right-[4.5rem]' : 'right-5',
          open && 'pointer-events-none opacity-0',
        )}
      >
        <span className="grid size-5 place-items-center rounded-full bg-ember-soft">
          <Sparkles className="size-3 text-ember-strong dark:text-ember" aria-hidden="true" />
        </span>
        Ask AI
        <kbd className="hidden rounded border bg-background px-1 font-mono text-[10px] text-muted-foreground sm:inline">
          {hint}
        </kbd>
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          showCloseButton={false}
          className="w-full gap-0 p-0 sm:max-w-md"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
            <span className="grid size-6 place-items-center rounded-md bg-ember-soft">
              <Sparkles className="size-3.5 text-ember-strong dark:text-ember" aria-hidden="true" />
            </span>
            <SheetTitle className="text-[13px] font-medium">Ask AI</SheetTitle>
            <SheetDescription className="sr-only">
              Ask questions about this project's users and behaviour.
            </SheetDescription>
            <div className="ml-auto flex items-center gap-0.5">
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => {
                  setThreadId(null);
                  setChatKey((k) => k + 1);
                }}
                aria-label="New chat"
                title="New chat"
              >
                <Plus />
              </Button>
              <Button variant="ghost" size="icon-xs" asChild title="Open in full page">
                <Link
                  href={fullPageHref}
                  onClick={() => setOpen(false)}
                  aria-label="Open in full page"
                >
                  <Maximize2 />
                </Link>
              </Button>
              <SheetClose asChild>
                <Button variant="ghost" size="icon-xs" aria-label="Close">
                  <X />
                </Button>
              </SheetClose>
            </div>
          </header>
          <div className="min-h-0 flex-1">
            {load.state === 'loading' ? (
              <ChatLoading />
            ) : load.status?.enabled ? (
              <AssistantChat
                key={`${projectId}-${chatKey}`}
                projectId={projectId}
                threadId={threadId}
                onThread={onThread}
                onThreadDiscarded={onThreadDiscarded}
                variant="panel"
                autoFocus
              />
            ) : (
              <div className="p-4">
                <AiDisabled
                  reachable={load.status !== null}
                  model={load.status?.model ?? null}
                  compact
                />
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function ChatLoading() {
  return (
    <div className="space-y-3 p-4">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  );
}
