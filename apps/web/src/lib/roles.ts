import type { Role } from '@clicklore/protocol/api';

/** Owners and admins change project settings, create projects and manage the team. */
export function canManage(role: Role): boolean {
  return role === 'owner' || role === 'admin';
}

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
};

/** One line per role, for pickers and explanations. */
export const ROLE_HELP: Record<Role, string> = {
  owner: 'Everything, including managing owners.',
  admin: 'Change project settings, create projects, invite and manage members.',
  member: 'View every project in the workspace and use the assistant.',
};
