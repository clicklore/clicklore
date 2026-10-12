import type { ProjectWithStatus } from '@clicklore/protocol/api';
import type { Metadata } from 'next';
import { LiveView } from '@/components/live/live-view';
import { apiFetch } from '@/lib/api';
import type { ProjectPageProps } from '@/lib/params';

export const metadata: Metadata = { title: 'Live' };

/** Local playground (apps/playground), linked from the empty state during development only. */
const PLAYGROUND_URL =
  process.env.NODE_ENV === 'production'
    ? null
    : (process.env.CLICKLORE_PLAYGROUND_URL ?? 'http://localhost:7003');

export default async function LivePage({ params }: ProjectPageProps) {
  const { projectId } = await params;
  const project = await apiFetch<ProjectWithStatus>(`/api/projects/${projectId}`);
  return (
    <LiveView
      projectId={project.id}
      playgroundUrl={
        PLAYGROUND_URL ? `${PLAYGROUND_URL}/?key=${encodeURIComponent(project.key)}` : null
      }
    />
  );
}
