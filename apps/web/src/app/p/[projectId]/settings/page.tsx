import type { ProjectWithStatus } from '@clicklore/protocol/api';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { InstallSnippets } from '@/components/settings/install-snippets';
import { LiveStatus } from '@/components/settings/live-status';
import { IngestKey, OriginsEditor, ProjectNameForm } from '@/components/settings/project-forms';
import { apiFetch, PUBLIC_API_URL } from '@/lib/api';
import type { ProjectPageProps } from '@/lib/params';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage({ params }: ProjectPageProps) {
  const { projectId } = await params;
  const project = await apiFetch<ProjectWithStatus>(`/api/projects/${projectId}`);

  return (
    <>
      <PageHeader
        title="Settings"
        description="Install Clicklore and manage how this project receives events."
      />
      <div className="max-w-4xl space-y-4">
        <LiveStatus initial={project} />

        <SettingsSection
          title="Install"
          description="Pick your stack. The SDK is ~10 KB, has no dependencies and starts capturing immediately."
        >
          <InstallSnippets projectKey={project.key} host={PUBLIC_API_URL} />
        </SettingsSection>

        <SettingsSection
          title="Ingest key"
          description="Safe to put in your frontend: it can only send events. Rotate it if someone abuses it."
        >
          <IngestKey project={project} />
        </SettingsSection>

        <SettingsSection
          title="Allowed origins"
          description="Only pages served from these origins can send events with this key."
        >
          <OriginsEditor project={project} />
        </SettingsSection>

        <SettingsSection title="Project name">
          <ProjectNameForm project={project} />
        </SettingsSection>
      </div>
    </>
  );
}

function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-4 rounded-lg border bg-card p-5 md:grid-cols-[220px_1fr]">
      <div>
        <h2 className="text-[13px] font-medium">{title}</h2>
        {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
