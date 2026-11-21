import type { Metadata } from 'next';
import { Logo } from '@/components/brand/logo';
import { CreateProjectForm } from '@/components/create-project-form';
import { getMe } from '@/lib/project';
import { canManage } from '@/lib/roles';

export const metadata: Metadata = { title: 'Create a project' };

export default async function OnboardingPage() {
  // Signed-in users only: redirects to /login otherwise.
  const me = await getMe();
  const target = me.workspaces.find((w) => canManage(w.role));
  if (!target) {
    return (
      <main className="flex min-h-dvh items-center justify-center px-4">
        <div className="w-full max-w-md space-y-8">
          <Logo className="text-lg" />
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">No projects yet</h1>
            <p className="text-sm text-muted-foreground">
              {me.workspaces.length === 0
                ? 'You are not in any workspace. Ask someone to send you an invite link.'
                : `Only owners and admins can create projects, and you are a member of ${me.workspaces.map((w) => w.name).join(', ')}. Ask one of them to create a project or make you an admin.`}
            </p>
          </div>
        </div>
      </main>
    );
  }
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-md space-y-8">
        <Logo className="text-lg" />
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">Create your first project</h1>
          <p className="text-sm text-muted-foreground">
            A project is one app you want to understand: your dashboard, your marketing site or a
            side project. You&apos;ll get an ingest key and a two-line install snippet next.
          </p>
        </div>
        <CreateProjectForm workspaceId={target.id} />
      </div>
    </main>
  );
}
