import { and, eq } from 'drizzle-orm';
import { hashPassword } from '../auth/password';
import { normalizeEmail } from '../auth/service';
import type { Db } from '../db/client';
import { memberships, projects, users, workspaces } from '../db/schema';

export const DEMO_EMAIL = 'demo@clicklore.dev';
export const DEMO_PASSWORD = 'clicklore-demo';
export const DEMO_WORKSPACE = 'Lisovate';
export const DEMO_PROJECTS = [
  { name: 'Playground', key: 'cl_dev_playground' },
  { name: 'BugBash (local)', key: 'cl_dev_bugbash' },
] as const;

export const ALLOW_PRODUCTION_FLAG = '--allow-production';

/**
 * The demo login and the `cl_dev_*` keys are published in the README, so seeding a production
 * database hands it to anyone. Returns why the seed must not run, or null when it may.
 */
export function seedRefusal(
  env: Record<string, string | undefined>,
  args: ReadonlySet<string>,
): string | null {
  if (env.NODE_ENV !== 'production' || args.has(ALLOW_PRODUCTION_FLAG)) return null;
  return (
    `Refusing to seed with NODE_ENV=production: the seed creates ${DEMO_EMAIL} with a publicly ` +
    `documented password and fixed ingest keys. Re-run with ${ALLOW_PRODUCTION_FLAG} only for a ` +
    'throwaway demo instance.'
  );
}

export interface DemoAccount {
  userId: string;
  workspaceId: string;
  projects: Record<(typeof DEMO_PROJECTS)[number]['key'], number>;
}

/** Idempotently creates the demo user, workspace and fixed-key local projects. */
export async function ensureDemoAccount(db: Db): Promise<DemoAccount> {
  return db.transaction(async (tx) => {
    const email = normalizeEmail(DEMO_EMAIL);
    let [user] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (!user) {
      [user] = await tx
        .insert(users)
        .values({ email, name: 'Demo User', passwordHash: await hashPassword(DEMO_PASSWORD) })
        .returning({ id: users.id });
    }

    let [workspace] = await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .innerJoin(memberships, eq(memberships.workspaceId, workspaces.id))
      .where(and(eq(memberships.userId, user!.id), eq(workspaces.name, DEMO_WORKSPACE)));
    if (!workspace) {
      [workspace] = await tx
        .insert(workspaces)
        .values({ name: DEMO_WORKSPACE })
        .returning({ id: workspaces.id });
      await tx
        .insert(memberships)
        .values({ workspaceId: workspace!.id, userId: user!.id, role: 'owner' });
    }

    const ids = {} as DemoAccount['projects'];
    for (const p of DEMO_PROJECTS) {
      let [row] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.key, p.key));
      if (!row) {
        [row] = await tx
          .insert(projects)
          .values({ workspaceId: workspace!.id, name: p.name, key: p.key })
          .returning({ id: projects.id });
      }
      ids[p.key] = row!.id;
    }
    return { userId: user!.id, workspaceId: workspace!.id, projects: ids };
  });
}
