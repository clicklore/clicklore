import type { InvitesResponse, MembersResponse } from '@clicklore/protocol/api';
import type { Metadata } from 'next';
import { AdminOnlyNote, SettingsSection } from '@/components/settings/settings-section';
import { Invites, MemberList, WorkspaceNameForm } from '@/components/settings/team';
import { apiFetch } from '@/lib/api';
import type { ProjectPageProps } from '@/lib/params';
import { getMe, getProjectContext } from '@/lib/project';
import { canManage } from '@/lib/roles';

export const metadata: Metadata = { title: 'Team' };

export default async function TeamPage({ params }: ProjectPageProps) {
  const [{ workspace: ws }, me] = await Promise.all([getProjectContext(params), getMe()]);
  const manage = canManage(ws.role);
  const [{ workspace, members }, invites] = await Promise.all([
    apiFetch<MembersResponse>(`/api/workspaces/${ws.id}/members`),
    manage
      ? apiFetch<InvitesResponse>(`/api/workspaces/${ws.id}/invites`).then((r) => r.invites)
      : Promise.resolve([]),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <SettingsSection
        title="Workspace"
        description="Projects belong to a workspace. Everyone in it sees all of its projects."
      >
        <WorkspaceNameForm workspace={workspace} />
      </SettingsSection>

      <SettingsSection
        title="Members"
        description="Owners and admins change project settings, create projects and manage the team. Members view every project and use the assistant."
      >
        <MemberList workspace={workspace} members={members} currentUserId={me.user.id} />
      </SettingsSection>

      <SettingsSection
        title="Invites"
        description="One-time links with an expiry. Share them yourself: Clicklore doesn’t send email."
      >
        {manage ? (
          <Invites workspace={workspace} invites={invites} />
        ) : (
          <AdminOnlyNote>
            Only owners and admins of {workspace.name} can invite people or change roles.
          </AdminOnlyNote>
        )}
      </SettingsSection>
    </div>
  );
}
