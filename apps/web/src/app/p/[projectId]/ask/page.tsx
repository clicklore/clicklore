import type { AiStatusResponse, AssistantThreadsResponse } from '@clicklore/protocol/api';
import { Sparkles } from 'lucide-react';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AiDisabled } from '@/components/assistant/ai-disabled';
import { AskWorkspace } from '@/components/assistant/ask-workspace';
import { PageHeader } from '@/components/page-header';
import { apiFetchOptional } from '@/lib/api';
import { formatCompact } from '@/lib/format';
import type { ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';

export const metadata: Metadata = { title: 'Ask AI' };

export default async function AskPage({ params }: ProjectPageProps) {
  const { projectId } = await getProjectContext(params);
  const [status, threads] = await Promise.all([
    apiFetchOptional<AiStatusResponse>(`/api/projects/${projectId}/ai/status`),
    apiFetchOptional<AssistantThreadsResponse>(`/api/projects/${projectId}/assistant/threads`),
  ]);

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            Ask AI
            <Sparkles className="size-4 text-ember" aria-hidden="true" />
          </span>
        }
        description="Questions in plain English, answered from this project's behaviour data."
        actions={status?.enabled ? <UsageToday status={status} /> : null}
        className="mb-4"
      />
      {status?.enabled ? (
        <Suspense>
          <AskWorkspace projectId={projectId} initialThreads={threads?.threads ?? []} />
        </Suspense>
      ) : (
        <AiDisabled reachable={status !== null} model={status?.model ?? null} />
      )}
    </>
  );
}

function UsageToday({ status }: { status: AiStatusResponse }) {
  const { tokens, costUsd, limitTokens } = status.usageToday;
  const pct = limitTokens > 0 ? Math.min(100, (tokens / limitTokens) * 100) : 0;
  return (
    <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
      {status.model && (
        <span className="hidden font-mono sm:inline">{status.model.split('/').pop()}</span>
      )}
      <span className="flex items-center gap-2" title="AI usage today for this workspace">
        <span className="tabular">
          {formatCompact(tokens)} / {formatCompact(limitTokens)} tokens today · $
          {costUsd.toFixed(3)}
        </span>
        <span className="h-1 w-14 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <span className="block h-full rounded-full bg-ember" style={{ width: `${pct}%` }} />
        </span>
      </span>
    </div>
  );
}
