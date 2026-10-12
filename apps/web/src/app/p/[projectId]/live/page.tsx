import type { Metadata } from 'next';
import { LiveView } from '@/components/live/live-view';
import type { ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';

export const metadata: Metadata = { title: 'Live' };

/** Local playground (apps/playground), linked from the empty state during development only. */
const PLAYGROUND_URL =
  process.env.NODE_ENV === 'production'
    ? null
    : (process.env.CLICKLORE_PLAYGROUND_URL ?? 'http://localhost:7003');

export default async function LivePage({ params }: ProjectPageProps) {
  const { project } = await getProjectContext(params);
  return (
    <LiveView
      projectId={project.id}
      playgroundUrl={
        PLAYGROUND_URL ? `${PLAYGROUND_URL}/?key=${encodeURIComponent(project.key)}` : null
      }
    />
  );
}
