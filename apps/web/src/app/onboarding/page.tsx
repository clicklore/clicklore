import type { Metadata } from 'next';
import { Logo } from '@/components/brand/logo';
import { CreateProjectForm } from '@/components/create-project-form';
import { getMe } from '@/lib/project';

export const metadata: Metadata = { title: 'Create a project' };

export default async function OnboardingPage() {
  // Signed-in users only: redirects to /login otherwise.
  await getMe();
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
        <CreateProjectForm />
      </div>
    </main>
  );
}
