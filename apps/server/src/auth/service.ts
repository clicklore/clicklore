import type { MeResponse, User, Workspace } from '@clicklore/protocol/api';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { Db } from '../db/client';
import { authSessions, memberships, projects, users, workspaces } from '../db/schema';
import { conflict } from '../http/errors';
import { dummyPasswordHash, hashPassword, verifyPassword } from './password';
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

export interface SessionUser {
  user: User;
  /** set when the sliding expiry was extended and the cookie should be re-issued */
  renewed: Session | null;
}

const PURGE_INTERVAL_MS = 60 * 60 * 1000;

export class AuthService {
  private lastPurge = 0;

  constructor(
    private readonly db: Db,
    private readonly onError: (error: unknown) => void = () => {},
  ) {}

  /** Creates the user with a personal workspace and a first project. */
  async signup(input: { name: string; email: string; password: string }): Promise<User> {
    const email = normalizeEmail(input.email);
    const passwordHash = await hashPassword(input.password);
    const taken = () => conflict('An account with this email already exists', 'email_taken');
    try {
      return await this.createAccount(email, input.name, passwordHash, taken);
    } catch (error) {
      // two concurrent signups for one email: the unique index decides, the loser gets 409
      if (isUniqueViolation(error)) throw taken();
      throw error;
    }
  }

  private createAccount(
    email: string,
    name: string,
    passwordHash: string,
    taken: () => Error,
  ): Promise<User> {
    return this.db.transaction(async (tx) => {
      const existing = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
      if (existing.length > 0) throw taken();
      const [user] = await tx
        .insert(users)
        .values({ email, name: name.trim(), passwordHash })
        .returning({ id: users.id, email: users.email, name: users.name });
      const [workspace] = await tx
        .insert(workspaces)
        .values({ name: `${firstName(name)}'s workspace` })
        .returning({ id: workspaces.id });
      await tx
        .insert(memberships)
        .values({ workspaceId: workspace!.id, userId: user!.id, role: 'owner' });
      await tx
        .insert(projects)
        .values({ workspaceId: workspace!.id, name: 'My app', key: newProjectKey() });
      return user!;
    });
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

  async resolveSession(token: string): Promise<SessionUser | null> {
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

    let renewed: Session | null = null;
    if (now.getTime() - row.lastSeenAt.getTime() > SESSION_REFRESH_MS) {
      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
      await this.db
        .update(authSessions)
        .set({ expiresAt, lastSeenAt: now })
        .where(eq(authSessions.tokenHash, tokenHash));
      renewed = { token, expiresAt };
    }
    return { user: { id: row.id, email: row.email, name: row.name }, renewed };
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

function isUniqueViolation(error: unknown): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if ((e as Error & { code?: unknown }).code === '23505') return true;
  }
  return false;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name.trim();
}
