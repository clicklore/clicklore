import type { Role, Workspace, WorkspaceMember } from '@clicklore/protocol/api';
import { and, asc, eq } from 'drizzle-orm';
import type { Tx } from '../auth/accounts';
import type { Db } from '../db/client';
import { memberships, users, workspaces } from '../db/schema';
import { notFound } from '../http/errors';
import { revokeInvitesCreatedBy } from './invites';
import { assertRemoval, assertRoleChange, canManage } from './rules';

/**
 * Workspaces and their members. Membership is the only access control: a member of a workspace
 * can open every project in it, with their workspace role (see `projects/access.ts`).
 */
export class WorkspaceService {
  constructor(private readonly db: Db) {}

  /** The workspace as `userId` sees it (with their role), or null when they are not a member. */
  async forMember(userId: string, workspaceId: string): Promise<Workspace | null> {
    const [row] = await this.db
      .select({ id: workspaces.id, name: workspaces.name, role: memberships.role })
      .from(workspaces)
      .innerJoin(
        memberships,
        and(eq(memberships.workspaceId, workspaces.id), eq(memberships.userId, userId)),
      )
      .where(eq(workspaces.id, workspaceId));
    return row ?? null;
  }

  async rename(workspaceId: string, name: string): Promise<void> {
    await this.db.update(workspaces).set({ name }).where(eq(workspaces.id, workspaceId));
  }

  async members(workspaceId: string): Promise<WorkspaceMember[]> {
    const rows = await this.db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: memberships.role,
        joinedAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.workspaceId, workspaceId))
      .orderBy(asc(memberships.createdAt), asc(users.email));
    return rows.map((r) => ({ ...r, joinedAt: r.joinedAt.toISOString() }));
  }

  /** `actorId` gives `targetId` the role `next` (rules in `rules.ts`). */
  changeRole(actorId: string, workspaceId: string, targetId: string, next: Role): Promise<void> {
    return this.locked(workspaceId, actorId, targetId, async (tx, change) => {
      assertRoleChange(change, next);
      if (change.target.role === next) return;
      await tx
        .update(memberships)
        .set({ role: next })
        .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, targetId)));
      // a demoted admin's outstanding invites must not outlive their right to invite
      if (canManage(change.target.role) && !canManage(next)) {
        await revokeInvitesCreatedBy(tx, workspaceId, targetId);
      }
    });
  }

  /**
   * `actorId` removes `targetId` from the workspace (`actorId === targetId` is leaving). Access
   * ends with the next request: every project route checks membership.
   */
  removeMember(actorId: string, workspaceId: string, targetId: string): Promise<void> {
    return this.locked(workspaceId, actorId, targetId, async (tx, change) => {
      assertRemoval(change);
      await tx
        .delete(memberships)
        .where(and(eq(memberships.workspaceId, workspaceId), eq(memberships.userId, targetId)));
      await revokeInvitesCreatedBy(tx, workspaceId, targetId);
    });
  }

  /**
   * Runs a membership change with the workspace row locked, so concurrent changes are serialised
   * and the owner count read here is still true when the change commits. 404 when the actor or
   * the target is not a member.
   */
  private locked(
    workspaceId: string,
    actorId: string,
    targetId: string,
    apply: (
      tx: Tx,
      change: {
        actor: { userId: string; role: Role };
        target: { userId: string; role: Role };
        owners: number;
      },
    ) => Promise<void>,
  ): Promise<void> {
    return this.db.transaction(async (tx) => {
      const locked = await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .for('update');
      if (locked.length === 0) throw notFound('Workspace not found');
      const roles = await tx
        .select({ userId: memberships.userId, role: memberships.role })
        .from(memberships)
        .where(eq(memberships.workspaceId, workspaceId));
      const actor = roles.find((r) => r.userId === actorId);
      if (!actor) throw notFound('Workspace not found');
      const target = roles.find((r) => r.userId === targetId);
      if (!target) throw notFound('Member not found');
      const owners = roles.filter((r) => r.role === 'owner').length;
      await apply(tx, { actor, target, owners });
    });
  }
}
