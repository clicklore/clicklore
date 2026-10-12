import { KeyRound } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { CodeBlock } from '@/components/settings/code-block';

/** Shown instead of AI features when the API has no model credentials (or can't be reached). */
export function AiDisabled({
  reachable,
  model,
  compact = false,
}: {
  reachable: boolean;
  /** model id from the AI status (e.g. "accounts/fireworks/models/…"), when the server names one */
  model: string | null;
  compact?: boolean;
}) {
  if (!reachable) {
    return (
      <EmptyState
        icon={KeyRound}
        title="The assistant isn't available"
        description="The Clicklore API didn't answer the AI status check. Make sure the API is running and up to date, then reload."
      />
    );
  }
  return (
    <EmptyState
      icon={KeyRound}
      title="AI isn't configured on this server"
      description={
        <>
          Clicklore uses{' '}
          {model ? <span className="font-mono text-xs">{model.split('/').pop()}</span> : 'a model'}{' '}
          on Fireworks for the assistant, feature areas and input themes. Give the API a key and
          restart it.
        </>
      }
      action={
        compact ? null : (
          <CodeBlock
            className="w-[min(32rem,80vw)] text-left"
            title="apps/server/.env"
            code={
              'FIREWORKS_API_KEY=fw_…\n# or read it from a file:\nFIREWORKS_API_KEY_FILE=/path/to/key.txt'
            }
          />
        )
      }
    />
  );
}
