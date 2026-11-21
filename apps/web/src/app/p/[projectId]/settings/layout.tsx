import { PageHeader } from '@/components/page-header';
import { SettingsTabs } from '@/components/settings/settings-tabs';
import { getProjectContext } from '@/lib/project';
import { ROLE_LABEL } from '@/lib/roles';

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const { base, project, workspace } = await getProjectContext(params);
  return (
    <>
      <PageHeader
        title="Settings"
        description={
          <>
            {project.name} in <span className="font-medium text-foreground">{workspace.name}</span>
            {' · '}you are {workspace.role === 'member' ? 'a' : 'an'}{' '}
            {ROLE_LABEL[workspace.role].toLowerCase()}
          </>
        }
        className="mb-3"
      />
      <SettingsTabs base={base} />
      {children}
    </>
  );
}
