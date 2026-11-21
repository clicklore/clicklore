import type { MeResponse, Role, SignupState, User, Workspace } from '@clicklore/protocol/api';
import { and, asc, eq, gt, lte, ne, sql } from 'drizzle-orm';
import type { SignupMode } from '../config';
import type { Db } from '../db/client';
import { authSessions, memberships, projects, users, workspaces } from '../db/schema';
import { conflict, HttpError, notFound } from '../http/errors';
import { claimInvite } from '../workspaces/invites';
import { normalizeEmail, type Tx } from './accounts';
import { dummyPasswordHash, hashPassword, verifyPassword } from './password';
import { SIGNUP_LOCK, signupClosed, signupOpen } from './signup';
import {
  hashToken,
  newProjectKey,
  newSessionToken,
  SESSION_REFRESH_MS,
  SESSION_TTL_MS,
} from './tokens';

export interface Session {
  token: string;
  expiresAt: Date;
}

const PURGE_INTERVAL_MS = 60 * 60 * 1000;

/** Where a new account lands. */
type Placement =
  /** self-service signup: subject to `SIGNUP_MODE`, gets its own workspace and first project */
  | { kind: 'signup' }
  /** signup through an invite: joins the invite's workspace, whatever `SIGNUP_MODE` says */
  | { kind: 'invite'; tokenHash: string }
  /** created by an operator (admin CLI): its own workspace, or an existing one with a role */
  | { kind: 'operator'; workspace?: { id: string; role: Role } };

/** One row of `user:list` (admin CLI). */
export interface UserListing extends User {
  createdAt: Date;
  workspaces: Workspace[];
}

export const wrongPassword = () =>
  new HttpError(403, 'wrong_password', 'The current password is not correct');

export class AuthService {
  private lastPurge = 0;

  constructor(
    private readonly db: Db,
    private readonly onError: (error: unknown) => void = () => {},
    readonly signupMode: SignupMode = 'open',
  ) {}

  async signupState(): Promise<SignupState> {
    const bootstrap = !(await hasUsers(this.db));
    return { mode: this.signupMode, open: signupOpen(this.signupMode, !bootstrap), bootstrap };
  }

  /**
   * Self-service signup: creates the user with a personal workspace and a first project, when
   * `SIGNUP_MODE` allows it (403 `signup_closed` otherwise). With an `invite` token the user joins
   * the invite's workspace instead, in any `SIGNUP_MODE`: the invite is the permission.
   */
  async signup(input: {
    name: string;
    email: string;
    password: string;
    invite?: string | undefined;
  }): Promise<User> {
    // Cheap early refusal, before spending a password hash; `createAccount` decides for real.
    if (input.invite === undefined && !(await this.signupState()).open) {
      throw signupClosed(this.signupMode);
    }
    return this.createAccount(
      input,
      input.invite === undefined
        ? { kind: 'signup' }
        : { kind: 'invite', tokenHash: hashToken(input.invite) },
    );
  }

  /**
   * An account created by an operator (admin CLI), whatever `SIGNUP_MODE` says: with its own
   * workspace and first project like a signup, or as a member of an existing workspace.
   */
  createUser(input: {
    name: string;
    email: string;
    password: string;
    workspace?: { id: string; role: Role } | undefined;
  }): Promise<User> {
    return this.createAccount(input, { kind: 'operator', workspace: input.workspace });
  }

  private async createAccount(
    input: { name: string; email: string; password: string },
    placement: Placement,
  ): Promise<User> {
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(input.password);
    const taken = () => conflict('An account with this email already exists', 'email_taken');
    try {
      return await this.db.transaction(async (tx) => {
        if (placement.kind === 'signup') await this.assertSignupAllowed(tx);
        const existing = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.email, email));
        if (existing.length > 0) throw taken();
        const [user] = await tx
          .insert(users)
          .values({ email, name: input.name.trim(), passwordHash })
          .returning({ id: users.id, email: users.email, name: users.name });
        if (placement.kind === 'invite') {
          // rolls the whole account back when the invite is dead, used concurrently or bound
          // to another email
          await claimInvite(tx, placement.tokenHash, user!);
        } else if (placement.kind === 'operator' && placement.workspace) {
          await joinExisting(tx, placement.workspace.id, user!.id, placement.workspace.role);
        } else {
          await createOwnWorkspace(tx, user!.id, input.name);
        }
        return user!;
      });
    } catch (error) {
      // two concurrent signups for one email: the unique index decides, the loser gets 409
      if (isUniqueViolation(error)) throw taken();
      throw error;
    }
  }

  /**
   * The authoritative signup check, inside the account's transaction. In `first-user` mode an
   * advisory lock serialises signups, so of two racing on an empty instance the second sees the
   * first's committed user and is refused. (Signup through an invite skips this check: an invite
   * is its own permission.)
   */
  private async assertSignupAllowed(tx: Tx): Promise<void> {
    if (this.signupMode === 'open') return;
    if (this.signupMode === 'first-user') {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${SIGNUP_LOCK})`);
    }
    if (!signupOpen(this.signupMode, await hasUsers(tx))) throw signupClosed(this.signupMode);
  }

  /** Returns the user for valid credentials, otherwise null (constant-ish time for unknown emails). */
  async verifyCredentials(emailInput: string, password: string): Promise<User | null> {
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .where(eq(users.email, normalizeEmail(emailInput)));
    if (!row) {
      await verifyPassword(password, await dummyPasswordHash());
      return null;
    }
    if (!(await verifyPassword(password, row.passwordHash))) return null;
    return { id: row.id, email: row.email, name: row.name };
  }

  async createSession(userId: string): Promise<Session> {
    this.purgeExpired();
    const token = newSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.db.insert(authSessions).values({ tokenHash: hashToken(token), userId, expiresAt });
    return { token, expiresAt };
  }

  /**
   * The signed-in user for a session token, or null. Extends the sliding expiry (server-side only,
   * the cookie outlives it) at most once per `SESSION_REFRESH_MS`.
   */
  async resolveSession(token: string): Promise<User | null> {
    const tokenHash = hashToken(token);
    const now = new Date();
    const [row] = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        lastSeenAt: authSessions.lastSeenAt,
      })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(and(eq(authSessions.tokenHash, tokenHash), gt(authSessions.expiresAt, now)));
    if (!row) {
      // an expired token is deleted on sight; the rest are swept at most hourly
      await this.db
        .delete(authSessions)
        .where(and(eq(authSessions.tokenHash, tokenHash), lte(authSessions.expiresAt, now)));
      this.purgeExpired();
      return null;
    }

    if (now.getTime() - row.lastSeenAt.getTime() > SESSION_REFRESH_MS) {
      await this.db
        .update(authSessions)
        .set({ expiresAt: new Date(now.getTime() + SESSION_TTL_MS), lastSeenAt: now })
        .where(eq(authSessions.tokenHash, tokenHash));
    }
    return { id: row.id, email: row.email, name: row.name };
  }

  /** Deletes expired sessions in the background, at most once per hour per process. */
  purgeExpired(now = Date.now()): void {
    if (now - this.lastPurge < PURGE_INTERVAL_MS) return;
    this.lastPurge = now;
    this.db
      .delete(authSessions)
      .where(lte(authSessions.expiresAt, new Date(now)))
      .then(
        () => {},
        (error: unknown) => this.onError(error),
      );
  }

  async deleteSession(token: string): Promise<void> {
    await this.db.delete(authSessions).where(eq(authSessions.tokenHash, hashToken(token)));
  }

  /**
   * A signed-in user changes their password (`current` must be right: 403 `wrong_password`).
   * Every other session of the user ends; the one in `keepToken` stays signed in.
   */
  async changePassword(
    userId: string,
    current: string,
    next: string,
    keepToken: string | undefined,
  ): Promise<void> {
    const [row] = await this.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId));
    if (!row || !(await verifyPassword(current, row.passwordHash))) throw wrongPassword();
    const passwordHash = await hashPassword(next);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
      await tx
        .delete(authSessions)
        .where(
          keepToken === undefined
            ? eq(authSessions.userId, userId)
            : and(
                eq(authSessions.userId, userId),
                ne(authSessions.tokenHash, hashToken(keepToken)),
              ),
        );
    });
  }

  /**
   * Sets a user's password without knowing the old one (admin CLI) and ends all their sessions.
   * 404 for an unknown email.
   */
  async resetPassword(emailInput: string, password: string): Promise<User> {
    const user = await this.userByEmail(emailInput);
    const passwordHash = await hashPassword(password);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
      await tx.delete(authSessions).where(eq(authSessions.userId, user.id));
    });
    return user;
  }

  /** Ends every session of a user (admin CLI); returns how many there were. */
  async revokeSessions(userId: string): Promise<number> {
    const rows = await this.db
      .delete(authSessions)
      .where(eq(authSessions.userId, userId))
      .returning({ tokenHash: authSessions.tokenHash });
    return rows.length;
  }

  /** 404 `not_found` for an unknown email. */
  async userByEmail(emailInput: string): Promise<User> {
    const [user] = await this.db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(eq(users.email, normalizeEmail(emailInput)));
    if (!user) throw notFound(`No account with the email ${normalizeEmail(emailInput)}`);
    return user;
  }

  /** Every account with its workspaces and roles, oldest first (admin CLI). */
  async listUsers(): Promise<UserListing[]> {
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        createdAt: users.createdAt,
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        role: memberships.role,
      })
      .from(users)
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .leftJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .orderBy(asc(users.createdAt), asc(users.id), asc(memberships.createdAt));
    const byId = new Map<string, UserListing>();
    for (const r of rows) {
      let user = byId.get(r.id);
      if (!user) {
        user = { id: r.id, email: r.email, name: r.name, createdAt: r.createdAt, workspaces: [] };
        byId.set(r.id, user);
      }
      if (r.workspaceId && r.workspaceName !== null && r.role) {
        user.workspaces.push({ id: r.workspaceId, name: r.workspaceName, role: r.role });
      }
    }
    return [...byId.values()];
  }

  async me(user: User): Promise<MeResponse> {
    const rows = await this.db
      .select({ id: workspaces.id, name: workspaces.name, role: memberships.role })
      .from(memberships)
      .innerJoin(workspaces, eq(workspaces.id, memberships.workspaceId))
      .where(eq(memberships.userId, user.id))
      .orderBy(workspaces.createdAt);
    const list: Workspace[] = rows.map((r) => ({ id: r.id, name: r.name, role: r.role }));
    return { user, workspaces: list };
  }
}

/** A personal workspace (owner) with a first project, as every self-service signup gets. */
async function createOwnWorkspace(tx: Tx, userId: string, name: string): Promise<void> {
  const [workspace] = await tx
    .insert(workspaces)
    .values({ name: `${firstName(name)}'s workspace` })
    .returning({ id: workspaces.id });
  await tx.insert(memberships).values({ workspaceId: workspace!.id, userId, role: 'owner' });
  await tx
    .insert(projects)
    .values({ workspaceId: workspace!.id, name: 'My app', key: newProjectKey() });
}

async function joinExisting(tx: Tx, workspaceId: string, userId: string, role: Role) {
  const [workspace] = await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId));
  if (!workspace) throw notFound(`No workspace with the id ${workspaceId}`);
  await tx.insert(memberships).values({ workspaceId, userId, role });
}

async function hasUsers(db: Db | Tx): Promise<boolean> {
  const rows = await db.select({ id: users.id }).from(users).limit(1);
  return rows.length > 0;
}

function isUniqueViolation(error: unknown): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if ((e as Error & { code?: unknown }).code === '23505') return true;
  }
  return false;
}

export { normalizeEmail };

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name.trim();
}
