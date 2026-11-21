import { Suspense } from 'react';
import { AskWidget } from '@/components/assistant/ask-widget';
import { Logo } from '@/components/brand/logo';
import { CommandMenu } from '@/components/shell/command-menu';
import { MobileNav } from '@/components/shell/mobile-nav';
import { ProjectSwitcher } from '@/components/shell/project-switcher';
import { SidebarNav } from '@/components/shell/sidebar-nav';
import { UserMenu } from '@/components/shell/user-menu';
import { getMe, getProjectContext, getProjects } from '@/lib/project';

export default async function ProjectLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const [me, projects, { projectId }] = await Promise.all([
    getMe(),
    getProjects(),
    getProjectContext(params),
  ]);

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-4 border-r bg-sidebar p-3 md:flex">
        <Logo className="px-1.5 pt-1 text-[15px]" />
        <ProjectSwitcher projects={projects} workspaces={me.workspaces} currentId={projectId} />
        <div className="flex flex-col gap-0.5">
          <CommandMenu projects={projects} projectId={projectId} />
          <Suspense>
            <SidebarNav projectId={projectId} />
          </Suspense>
        </div>
        <div className="mt-auto">
          <UserMenu user={me.user} />
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <Suspense>
          <MobileNav
            user={me.user}
            projects={projects}
            workspaces={me.workspaces}
            projectId={projectId}
          />
        </Suspense>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pt-5 pb-16 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
      <AskWidget projectId={projectId} />
    </div>
  );
}
