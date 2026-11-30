import type { Invite, InvitePreview, InviteRole, Role, User } from '@clicklore/protocol/api';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { normalizeEmail, type Tx } from '../auth/accounts';
import { hashToken, newSessionToken } from '../auth/tokens';
import type { Db } from '../db/client';
import { invites, memberships, users, workspaces } from '../db/schema';
import { conflict, HttpError, notFound } from '../http/errors';
import { assertCanInvite } from './rules';

export const INVITE_DEFAULT_DAYS = 7;
export const INVITE_MAX_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Invite tokens are `newSessionToken()`s (43 base64url characters); anything else is not one. */
const TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

type InviteRow = typeof invites.$inferSelect;

/** The dashboard page that accepts invites. The token goes in the fragment, which browsers never send. */
export function inviteUrl(webOrigin: string, token: string): string {
  return `${webOrigin}/invite#${token}`;
}

const invalid = (message: string, status = 410) => new HttpError(status, 'invite_invalid', message);

/** Why an invite row cannot be used now, or null when it can. */
function deadReason(row: InviteRow, now: Date): HttpError | null {
  if (row.revokedAt) return invalid('This invite was revoked. Ask for a new one.');
  if (row.acceptedAt) return invalid('This invite has already been used. Ask for a new one.');
  if (row.expiresAt <= now) return invalid('This invite has expired. Ask for a new one.');
  return null;
}

function emailMismatch(): HttpError {
  return new HttpError(
    403,
    'invite_email_mismatch',
    'This invite is for a different email address.',
  );
}

export const alreadyMember = () =>
  conflict('You are already a member of this workspace.', 'already_member');

/**
 * Marks the invite with token hash `tokenHash` as used by `user` and adds them to its workspace,
 * inside the caller's transaction. Returns the workspace and role. The row is locked (`FOR
 * UPDATE`), so of two concurrent claims the second waits, then sees `accepted_at` and fails;
 * a failure later in the caller's transaction rolls the claim back.
 */
export async function claimInvite(
  tx: Tx,
  tokenHash: string,
  user: { id: string; email: string },
): Promise<{ workspaceId: string; name: string; role: InviteRole }> {
  const [row] = await tx
    .select()
    .from(invites)
    .where(eq(invites.tokenHash, tokenHash))
    .for('update');
  if (!row) throw invalid('This invite link is not valid. Check that you copied all of it.', 404);
  const dead = deadReason(row, new Date());
  if (dead) throw dead;
  if (row.email && row.email !== normalizeEmail(user.email)) throw emailMismatch();
  const inserted = await tx
    .insert(memberships)
    .values({ workspaceId: row.workspaceId, userId: user.id, role: row.role })
    .onConflictDoNothing()
    .returning({ userId: memberships.userId });
  // the invite stays open for the person it was meant for
  if (inserted.length === 0) throw alreadyMember();
  await tx
    .update(invites)
    .set({ acceptedAt: new Date(), acceptedBy: user.id })
    .where(eq(invites.id, row.id));
  const [workspace] = await tx
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, row.workspaceId));
  return { workspaceId: row.workspaceId, name: workspace?.name ?? '', role: inviteRole(row.role) };
}

/** Rejects anything that cannot be an invite token before it reaches the database. */
export function parseInviteToken(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN.test(value)) {
    throw invalid('This invite link is not valid. Check that you copied all of it.', 404);
  }
  return value;
}

function inviteRole(role: Role): InviteRole {
  // the column shares the role enum; the service never writes `owner` into it
  return role === 'admin' ? 'admin' : 'member';
}

export class InviteService {
  constructor(private readonly db: Db) {}

  /**
   * Creates an invite; the token is returned once and only its hash is stored.
   *
   * `createdBy` is the inviting member, or null for the operator (admin CLI). A member's right to
   * invite is checked here, in the transaction that inserts the invite and with the workspace
   * row locked: demoting or removing a member takes the same lock `FOR UPDATE` (see
   * `WorkspaceService`) and then revokes the invites they created. So either this insert commits
   * first and that revocation sees it, or the role change commits first and this throws (403
   * after a demotion, 404 after a removal). A role checked before the transaction could be stale
   * by the time of the insert, and the invite would outlive the revocation.
   */
  async create(input: {
    workspaceId: string;
    role: InviteRole;
    email?: string | undefined;
    days?: number | undefined;
    createdBy: string | null;
  }): Promise<{ invite: Invite; token: string }> {
    const token = newSessionToken();
    const days = input.days ?? INVITE_DEFAULT_DAYS;
    if (!Number.isInteger(days) || days < 1 || days > INVITE_MAX_DAYS) {
      throw new HttpError(400, 'bad_request', `Invites expire after 1-${INVITE_MAX_DAYS} days`);
    }
    const createdBy = input.createdBy;
    return this.db.transaction(async (tx) => {
      // A shared lock: invites are created concurrently, membership changes are kept out.
      const [workspace] = await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, input.workspaceId))
        .for('share');
      if (!workspace) throw notFound(`No workspace with the id ${input.workspaceId}`);
      let creatorName: string | null = null;
      if (createdBy !== null) {
        const [creator] = await tx
          .select({ role: memberships.role, name: users.name })
          .from(memberships)
          .innerJoin(users, eq(users.id, memberships.userId))
          .where(
            and(eq(memberships.workspaceId, input.workspaceId), eq(memberships.userId, createdBy)),
          );
        // no longer a member: the same answer as for a workspace they cannot see
        if (!creator) throw notFound('Workspace not found');
        assertCanInvite(creator.role, input.role);
        creatorName = creator.name;
      }
      const [row] = await tx
        .insert(invites)
        .values({
          workspaceId: input.workspaceId,
          tokenHash: hashToken(token),
          role: input.role,
          email: input.email ? normalizeEmail(input.email) : null,
          createdBy,
          expiresAt: new Date(Date.now() + days * DAY_MS),
        })
        .returning();
      return { invite: toInvite(row!, creatorName), token };
    });
  }

  /** Open invites of a workspace (not used, not revoked, not expired), newest first. */
  async list(workspaceId: string): Promise<Invite[]> {
    const rows = await this.db
      .select({ invite: invites, creator: users.name })
      .from(invites)
      .leftJoin(users, eq(users.id, invites.createdBy))
      .where(and(eq(invites.workspaceId, workspaceId), openInvite()))
      .orderBy(desc(invites.createdAt));
    return rows.map((r) => toInvite(r.invite, r.creator));
  }

  /** Revokes an open invite; false when there is no such open invite in the workspace. */
  async revoke(workspaceId: string, inviteId: string): Promise<boolean> {
    const rows = await this.db
      .update(invites)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(invites.id, inviteId),
          eq(invites.workspaceId, workspaceId),
          isNull(invites.acceptedAt),
          isNull(invites.revokedAt),
        ),
      )
      .returning({ id: invites.id });
    return rows.length > 0;
  }

  /** What accepting would do, for the invite page; throws `invite_invalid` for dead invites. */
  async preview(token: string, user: User | null): Promise<InvitePreview> {
    const [row] = await this.db
      .select({ invite: invites, workspace: workspaces.name, creator: users.name })
      .from(invites)
      .innerJoin(workspaces, eq(workspaces.id, invites.workspaceId))
      .leftJoin(users, eq(users.id, invites.createdBy))
      .where(eq(invites.tokenHash, hashToken(token)));
    if (!row) throw invalid('This invite link is not valid. Check that you copied all of it.', 404);
    const dead = deadReason(row.invite, new Date());
    if (dead) throw dead;
    let member = false;
    if (user) {
      const [m] = await this.db
        .select({ role: memberships.role })
        .from(memberships)
        .where(
          and(eq(memberships.workspaceId, row.invite.workspaceId), eq(memberships.userId, user.id)),
        );
      member = m !== undefined;
    }
    return {
      workspace: { id: row.invite.workspaceId, name: row.workspace },
      role: inviteRole(row.invite.role),
      email: row.invite.email,
      expiresAt: row.invite.expiresAt.toISOString(),
      invitedBy: row.creator,
      user,
      alreadyMember: member,
    };
  }

  /** A signed-in user accepts: joins the workspace with the invite's role. */
  accept(
    token: string,
    user: { id: string; email: string },
  ): Promise<{ workspaceId: string; name: string; role: InviteRole }> {
    return this.db.transaction((tx) => claimInvite(tx, hashToken(token), user));
  }
}

/** Open invites created by `userId` in a workspace are revoked when they lose the right to invite. */
export async function revokeInvitesCreatedBy(
  tx: Tx,
  workspaceId: string,
  userId: string,
): Promise<number> {
  const rows = await tx
    .update(invites)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(invites.workspaceId, workspaceId),
        eq(invites.createdBy, userId),
        isNull(invites.acceptedAt),
        isNull(invites.revokedAt),
      ),
    )
    .returning({ id: invites.id });
  return rows.length;
}

function openInvite() {
  return and(
    isNull(invites.acceptedAt),
    isNull(invites.revokedAt),
    gt(invites.expiresAt, sql`now()`),
  );
}

function toInvite(row: InviteRow, creator: string | null): Invite {
  return {
    id: row.id,
    role: inviteRole(row.role),
    email: row.email,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    createdBy: creator,
  };
}
