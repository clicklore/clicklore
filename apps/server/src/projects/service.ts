import type { Project, Role } from '@clicklore/protocol/api';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import { newProjectKey } from '../auth/tokens';
import type { Db } from '../db/client';
import { memberships, type ProjectRow, projects, workspaces } from '../db/schema';

export interface ProjectAccess {
  project: Project;
  role: Role;
}

const ROLE_RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 };

export function hasRole(role: Role, minimum: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}

export class ProjectService {
  constructor(private readonly db: Db) {}

  /** The caller's role on the project, or null when they are not a member of its workspace. */
  async access(userId: string, projectId: number): Promise<ProjectAccess | null> {
    const [row] = await this.db
      .select({ project: projects, role: memberships.role })
      .from(projects)
      .innerJoin(
        memberships,
        and(eq(memberships.workspaceId, projects.workspaceId), eq(memberships.userId, userId)),
      )
      .where(eq(projects.id, projectId));
    return row ? { project: toProject(row.project, row.role), role: row.role } : null;
  }

  /** Projects of every workspace the user belongs to, each with the user's role there. */
  async listForUser(userId: string): Promise<Project[]> {
    const rows = await this.db
      .select({ project: projects, role: memberships.role })
      .from(projects)
      .innerJoin(
        memberships,
        and(eq(memberships.workspaceId, projects.workspaceId), eq(memberships.userId, userId)),
      )
      .orderBy(asc(projects.createdAt), asc(projects.id));
    return rows.map((r) => toProject(r.project, r.role));
  }

  /** Workspaces where the user may create projects (owner/admin), oldest membership first. */
  async manageableWorkspaces(userId: string): Promise<Array<{ id: string; role: Role }>> {
    const rows = await this.db
      .select({ id: memberships.workspaceId, role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.userId, userId), inArray(memberships.role, ['owner', 'admin'])))
      .orderBy(asc(memberships.createdAt));
    return rows;
  }

  /**
   * Creates a project (`role`: the creator's), or returns null when the workspace already holds
   * `maxProjects`. The workspace row is locked for the count and insert, so concurrent creates
   * cannot exceed it.
   */
  async create(
    workspaceId: string,
    name: string,
    maxProjects: number,
    role: Role,
  ): Promise<Project | null> {
    return this.db.transaction(async (tx) => {
      await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .for('update');
      const [counted] = await tx
        .select({ n: count() })
        .from(projects)
        .where(eq(projects.workspaceId, workspaceId));
      if ((counted?.n ?? 0) >= maxProjects) return null;
      const [row] = await tx
        .insert(projects)
        .values({ workspaceId, name, key: newProjectKey() })
        .returning();
      return toProject(row!, role);
    });
  }

  async update(
    projectId: number,
    patch: { name?: string; allowedOrigins?: string[] },
    role: Role,
  ): Promise<Project> {
    const [row] = await this.db
      .update(projects)
      .set(patch)
      .where(eq(projects.id, projectId))
      .returning();
    return toProject(row!, role);
  }

  async rotateKey(projectId: number, role: Role): Promise<Project> {
    const [row] = await this.db
      .update(projects)
      .set({ key: newProjectKey() })
      .where(eq(projects.id, projectId))
      .returning();
    return toProject(row!, role);
  }
}

function toProject(row: ProjectRow, role: Role): Project {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    role,
    name: row.name,
    key: row.key,
    allowedOrigins: row.allowedOrigins,
    createdAt: row.createdAt.toISOString(),
  };
}
