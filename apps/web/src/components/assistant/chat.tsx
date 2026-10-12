'use client';

import type {
  AssistantMessage,
  AssistantThread,
  AssistantThreadResponse,
  AssistantToolStep,
} from '@clicklore/protocol/api';
import {
  ArrowUp,
  Check,
  ChevronRight,
  CircleAlert,
  RotateCcw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { AskError, askAssistant } from '@/lib/assistant';
import { clientApi } from '@/lib/client-api';
import { formatCompact, formatDuration } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AssistantMarkdown } from './markdown';

export const SUGGESTED_QUESTIONS = [
  'Who were the most active users in the last 6 hours?',
  'Which features does nobody use?',
  'Where do people rage-click the most?',
  'What changed compared to last week?',
  'Which pages have the most errors?',
  'What do people search for?',
] as const;

type Status = 'streaming' | 'done' | 'error' | 'stopped';

interface UserItem {
  kind: 'user';
  key: string;
  content: string;
}

interface AssistantItem {
  kind: 'assistant';
  key: string;
  content: string;
  steps: AssistantToolStep[];
  usage: AssistantMessage['usage'];
  status: Status;
  error: string | null;
  /** the question this answers, for retry */
  question: string;
}

type ChatItem = UserItem | AssistantItem;

function fromMessages(messages: AssistantMessage[]): ChatItem[] {
  let lastQuestion = '';
  return messages.map((m) => {
    if (m.role === 'user') {
      lastQuestion = m.content;
      return { kind: 'user', key: m.id, content: m.content };
    }
    return {
      kind: 'assistant',
      key: m.id,
      content: m.content,
      steps: m.steps,
      usage: m.usage,
      status: 'done',
      error: null,
      question: lastQuestion,
    };
  });
}

let keySeq = 0;
const localKey = () => `local-${++keySeq}`;

export interface AssistantChatProps {
  projectId: number;
  /** thread to show; null starts a new conversation */
  threadId: string | null;
  /** called when the server creates or renames the thread of this conversation */
  onThread?(thread: AssistantThread): void;
  /**
   * called when the server dropped a thread this chat had just created, because its first
   * question failed or was stopped; the parent should forget it (list, URL)
   */
  onThreadDiscarded?(threadId: string): void;
  variant?: 'page' | 'panel';
  autoFocus?: boolean;
}

/** The assistant conversation: messages, streaming answers and the composer. */
export function AssistantChat({
  projectId,
  threadId,
  onThread,
  onThreadDiscarded,
  variant = 'page',
  autoFocus = false,
}: AssistantChatProps) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [announce, setAnnounce] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  /** the thread follow-up questions go to (null: the next question starts a new one) */
  const activeThreadRef = useRef<string | null>(threadId);
  /**
   * the thread whose messages are on screen (undefined: none loaded yet). When the parent passes
   * this id back (echoing a thread our own question created, or dropped), there is nothing to load.
   */
  const shownThreadRef = useRef<string | null | undefined>(undefined);
  /** threads the server deleted after their first question failed: never load them */
  const discardedRef = useRef(new Set<string>());
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const onThreadRef = useRef(onThread);
  const onThreadDiscardedRef = useRef(onThreadDiscarded);
  useEffect(() => {
    onThreadRef.current = onThread;
    onThreadDiscardedRef.current = onThreadDiscarded;
  }, [onThread, onThreadDiscarded]);

  useEffect(() => {
    if (threadId === shownThreadRef.current) return;
    if (threadId && discardedRef.current.has(threadId)) return;
    shownThreadRef.current = threadId;
    activeThreadRef.current = threadId;
    abortRef.current?.abort();
    stickRef.current = true;
    setLoadError(null);
    if (!threadId) {
      setItems([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let settled = false;
    setLoading(true);
    clientApi<AssistantThreadResponse>(
      `/api/projects/${projectId}/assistant/threads/${encodeURIComponent(threadId)}`,
      { signal: controller.signal },
    )
      .then((res) => setItems(fromMessages(res.messages)))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setItems([]);
        setLoadError(error instanceof Error ? error.message : 'Could not load this conversation.');
      })
      .finally(() => {
        settled = true;
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      // Cut short (another thread picked, or React re-running effects): load it again next time.
      if (!settled) shownThreadRef.current = undefined;
    };
  }, [projectId, threadId]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Keep the newest content in view while streaming, unless the user scrolled up to read.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  });

  const updateAssistant = useCallback(
    (key: string, patch: (item: AssistantItem) => AssistantItem) => {
      setItems((current) =>
        current.map((item) => (item.kind === 'assistant' && item.key === key ? patch(item) : item)),
      );
    },
    [],
  );

  const send = useCallback(
    async (text: string, replaceKey?: string) => {
      const question = text.trim();
      if (!question || streaming) return;
      const controller = new AbortController();
      abortRef.current = controller;
      const key = localKey();
      /** set when this question started a new thread (the server drops it if the question fails) */
      let createdThread = null as string | null;
      stickRef.current = true;
      setStreaming(true);
      setAnnounce('Assistant is answering…');
      setItems((current) => {
        const base = replaceKey
          ? current.filter((item) => item.key !== replaceKey)
          : [...current, { kind: 'user' as const, key: localKey(), content: question }];
        return [
          ...base,
          {
            kind: 'assistant',
            key,
            content: '',
            steps: [],
            usage: null,
            status: 'streaming',
            error: null,
            question,
          },
        ];
      });

      try {
        await askAssistant(
          projectId,
          { message: question, threadId: activeThreadRef.current ?? undefined },
          {
            onThread: (thread) => {
              if (activeThreadRef.current !== thread.id) createdThread = thread.id;
              activeThreadRef.current = thread.id;
              shownThreadRef.current = thread.id;
              onThreadRef.current?.(thread);
            },
            onStep: (step) => updateAssistant(key, (a) => ({ ...a, steps: [...a.steps, step] })),
            onDelta: (delta) => updateAssistant(key, (a) => ({ ...a, content: a.content + delta })),
            onDone: (message) =>
              updateAssistant(key, (a) => ({
                ...a,
                content: message.content,
                steps: message.steps.length > 0 ? message.steps : a.steps,
                usage: message.usage,
                status: 'done',
              })),
          },
          controller.signal,
        );
        setAnnounce('Answer ready.');
      } catch (error) {
        if (createdThread) {
          // The server deleted the thread again; Retry starts a new one.
          discardedRef.current.add(createdThread);
          if (activeThreadRef.current === createdThread) {
            activeThreadRef.current = null;
            shownThreadRef.current = null;
          }
          onThreadDiscardedRef.current?.(createdThread);
        }
        if (controller.signal.aborted) {
          updateAssistant(key, (a) => ({ ...a, status: 'stopped' }));
          setAnnounce('Stopped.');
        } else {
          const message =
            error instanceof AskError || error instanceof Error
              ? error.message
              : 'Something went wrong.';
          updateAssistant(key, (a) => ({ ...a, status: 'error', error: message }));
          setAnnounce(`Error: ${message}`);
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [projectId, streaming, updateAssistant],
  );

  const stop = () => abortRef.current?.abort();

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  }

  const empty = !loading && !loadError && items.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className={cn('min-h-0 flex-1 overflow-y-auto', variant === 'page' ? 'px-1' : 'px-4')}
      >
        <div
          className={cn(
            'mx-auto flex w-full flex-col gap-5',
            variant === 'page' ? 'max-w-3xl py-6' : 'py-4',
          )}
        >
          {loading && <ChatSkeleton />}
          {loadError && (
            <p className="flex items-center gap-2 rounded-md border border-dashed px-3 py-2.5 text-[13px] text-muted-foreground">
              <CircleAlert className="size-4 text-friction" />
              {loadError}
            </p>
          )}
          {empty && <Suggestions variant={variant} onPick={(q) => void send(q)} />}
          {items.map((item) =>
            item.kind === 'user' ? (
              <UserBubble key={item.key} content={item.content} />
            ) : (
              <AssistantAnswer
                key={item.key}
                item={item}
                onRetry={() => void send(item.question, item.key)}
              />
            ),
          )}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
      <Composer
        variant={variant}
        streaming={streaming}
        autoFocus={autoFocus}
        onSend={(text) => void send(text)}
        onStop={stop}
      />
    </div>
  );
}

function ChatSkeleton() {
  return (
    <div className="flex flex-col gap-5" role="status" aria-label="Loading conversation">
      <Skeleton className="ml-auto h-9 w-2/5 rounded-lg" />
      <div className="space-y-2">
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-4 w-3/5" />
      </div>
    </div>
  );
}

function Suggestions({
  variant,
  onPick,
}: {
  variant: 'page' | 'panel';
  onPick(question: string): void;
}) {
  return (
    <div
      className={cn(
        'flex flex-col',
        variant === 'page' ? 'items-center pt-10 text-center' : 'pt-2',
      )}
    >
      <span className="mb-3 grid size-9 place-items-center rounded-full bg-ember-soft">
        <Sparkles className="size-4 text-ember-strong dark:text-ember" />
      </span>
      <h2 className="text-[15px] font-semibold tracking-tight">Ask about your users</h2>
      <p className="mt-1 max-w-md text-[13px] text-muted-foreground">
        Answers come from this project&apos;s clicks, pages, people and friction.
      </p>
      <div
        className={cn(
          'mt-5 flex flex-wrap gap-2',
          variant === 'page' ? 'max-w-xl justify-center' : 'flex-col',
        )}
      >
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onPick(q)}
            className="rounded-md border bg-card px-3 py-1.5 text-left text-[13px] text-foreground/85 transition-colors hover:border-ember/40 hover:bg-ember-soft/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

function UserBubble({ content }: { content: string }) {
  return (
    <div className="flex justify-end">
      <p className="max-w-[85%] rounded-lg rounded-br-sm bg-secondary px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-secondary-foreground">
        {content}
      </p>
    </div>
  );
}

function AssistantAnswer({ item, onRetry }: { item: AssistantItem; onRetry(): void }) {
  const live = item.status === 'streaming';
  const thinking = live && item.content === '';
  return (
    <article className="group flex gap-3" aria-busy={live}>
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-ember-soft">
        <Sparkles className="size-3.5 text-ember-strong dark:text-ember" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        {item.steps.length > 0 &&
          (live ? <StepList steps={item.steps} /> : <StepsDisclosure steps={item.steps} />)}
        {thinking && (
          <p className="flex items-center gap-2 py-0.5 text-[13px] text-muted-foreground">
            <span className="size-1.5 animate-pulse rounded-full bg-ember" />
            {item.steps.length > 0 ? 'Writing the answer…' : 'Looking at your data…'}
          </p>
        )}
        {item.content && (
          <div
            className={cn(
              live &&
                '[&>div>*:last-child]:after:content-["▍"] [&>div>*:last-child]:after:ml-0.5 [&>div>*:last-child]:after:animate-pulse [&>div>*:last-child]:after:text-ember',
            )}
          >
            <AssistantMarkdown>{item.content}</AssistantMarkdown>
          </div>
        )}
        {item.status === 'error' && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
            <span className="flex items-center gap-1.5 text-friction">
              <CircleAlert className="size-3.5" />
              {item.error}
            </span>
            <Button variant="outline" size="xs" onClick={onRetry}>
              <RotateCcw />
              Retry
            </Button>
          </div>
        )}
        {item.status === 'stopped' && (
          <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            Stopped.
            <Button variant="ghost" size="xs" onClick={onRetry}>
              <RotateCcw />
              Ask again
            </Button>
          </div>
        )}
        {item.status === 'done' && item.usage && <UsageNote usage={item.usage} />}
      </div>
    </article>
  );
}

function StepLine({ step }: { step: AssistantToolStep }) {
  return (
    <li className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      {step.ok ? (
        <Check className="size-3 shrink-0 text-usage" aria-label="done" />
      ) : (
        <X className="size-3 shrink-0 text-friction" aria-label="failed" />
      )}
      <span className="truncate">{step.label}</span>
      <span className="shrink-0 tabular opacity-70">
        {step.rows !== null && ` · ${formatCompact(step.rows)} ${step.rows === 1 ? 'row' : 'rows'}`}
        {` · ${formatDuration(step.ms)}`}
      </span>
    </li>
  );
}

function StepList({ steps }: { steps: AssistantToolStep[] }) {
  return (
    <ul className="mb-2 flex flex-col gap-1">
      {steps.map((step, i) => (
        // Steps are append-only within an answer, so the index is a stable key.
        // biome-ignore lint/suspicious/noArrayIndexKey: append-only list
        <StepLine key={i} step={step} />
      ))}
    </ul>
  );
}

function StepsDisclosure({ steps }: { steps: AssistantToolStep[] }) {
  return (
    <details className="group/steps mb-2">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded text-xs text-muted-foreground select-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3 transition-transform group-open/steps:rotate-90" />
        Used {steps.length} {steps.length === 1 ? 'tool' : 'tools'}
      </summary>
      <div className="mt-1.5 ml-1 border-l pl-3">
        <StepList steps={steps} />
      </div>
    </details>
  );
}

function UsageNote({ usage }: { usage: NonNullable<AssistantMessage['usage']> }) {
  const tokens = usage.inputTokens + usage.outputTokens;
  const cost =
    usage.costUsd < 0.01 ? `$${usage.costUsd.toFixed(4)}` : `$${usage.costUsd.toFixed(2)}`;
  return (
    <p className="mt-2 text-[11px] text-muted-foreground/70 tabular">
      {formatCompact(tokens)} tokens · {cost} · {formatDuration(usage.ms)}
    </p>
  );
}

function Composer({
  variant,
  streaming,
  autoFocus,
  onSend,
  onStop,
}: {
  variant: 'page' | 'panel';
  streaming: boolean;
  autoFocus: boolean;
  onSend(text: string): void;
  onStop(): void;
}) {
  const [value, setValue] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  // Grow with the content up to ~8 lines.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  });

  function submit() {
    if (streaming || !value.trim()) return;
    onSend(value);
    setValue('');
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={cn(
        'shrink-0',
        variant === 'page' ? 'pb-1' : 'border-t p-3',
        // Next's dev indicator sits bottom-right over the panel; keep the send button clear of it.
        variant === 'panel' && process.env.NODE_ENV === 'development' && 'pr-16',
      )}
    >
      <div
        className={cn(
          'mx-auto flex w-full items-end gap-2 rounded-lg border bg-card p-1.5 pl-3 shadow-xs transition-colors focus-within:border-ember/50 focus-within:ring-2 focus-within:ring-ring/30',
          variant === 'page' && 'max-w-3xl',
        )}
      >
        <textarea
          ref={ref}
          rows={1}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask about clicks, people, pages or friction…"
          aria-label="Message the assistant"
          className="max-h-[180px] min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[13px] leading-5 outline-none placeholder:text-muted-foreground"
        />
        {streaming ? (
          <Button
            type="button"
            size="icon-sm"
            variant="secondary"
            onClick={onStop}
            aria-label="Stop generating"
          >
            <Square className="size-3 fill-current" />
          </Button>
        ) : (
          <Button type="submit" size="icon-sm" disabled={!value.trim()} aria-label="Send">
            <ArrowUp />
          </Button>
        )}
      </div>
      {variant === 'page' && (
        <p className="mx-auto mt-1.5 max-w-3xl px-1 text-[11px] text-muted-foreground">
          Enter to send · Shift+Enter for a new line · AI answers can be wrong, so double-check
          numbers that matter.
        </p>
      )}
    </form>
  );
}
