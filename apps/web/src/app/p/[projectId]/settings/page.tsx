import type { Metadata } from 'next';
import { InstallSnippets } from '@/components/settings/install-snippets';
import { LiveStatus } from '@/components/settings/live-status';
import { IngestKey, OriginsEditor, ProjectNameForm } from '@/components/settings/project-forms';
import { AdminOnlyNote, SettingsSection } from '@/components/settings/settings-section';
import { publicApiUrl } from '@/lib/api';
import type { ProjectPageProps } from '@/lib/params';
import { getProjectContext } from '@/lib/project';
import { canManage } from '@/lib/roles';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage({ params }: ProjectPageProps) {
  const { project } = await getProjectContext(params);
  const manage = canManage(project.role);

  return (
    <div className="max-w-4xl space-y-4">
      {!manage && (
        <AdminOnlyNote>
          You can install Clicklore with this project’s key, but only owners and admins of the
          workspace can rotate the key, change allowed origins or rename the project.
        </AdminOnlyNote>
      )}

      <LiveStatus initial={project} />

      <SettingsSection
        title="Install"
        description="Pick your stack. The SDK is about 12 KB, has no dependencies and starts capturing immediately."
      >
        <InstallSnippets projectKey={project.key} host={await publicApiUrl()} />
      </SettingsSection>

      <SettingsSection
        title="Ingest key"
        description={
          manage
            ? 'Safe to put in your frontend: it can only send events. Rotate it if someone abuses it.'
            : 'Safe to put in your frontend: it can only send events.'
        }
      >
        <IngestKey project={project} readOnly={!manage} />
      </SettingsSection>

      <SettingsSection
        title="Allowed origins"
        description="Only pages served from these origins can send events with this key."
      >
        <OriginsEditor project={project} readOnly={!manage} />
      </SettingsSection>

      <SettingsSection title="Project name">
        <ProjectNameForm project={project} readOnly={!manage} />
      </SettingsSection>
    </div>
  );
}
