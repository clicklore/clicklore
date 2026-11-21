'use client';

import type { ProjectWithStatus, User, Workspace } from '@clicklore/protocol/api';
import { Menu } from 'lucide-react';
import { useState } from 'react';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ProjectSwitcher } from './project-switcher';
import { SidebarNav } from './sidebar-nav';
import { UserMenu } from './user-menu';

export function MobileNav({
  user,
  projects,
  workspaces,
  projectId,
}: {
  user: User;
  projects: ProjectWithStatus[];
  workspaces: Workspace[];
  projectId: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur md:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Open navigation">
            <Menu />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-3">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <div className="flex h-full flex-col gap-4">
            <Logo className="px-1 pt-1" />
            <ProjectSwitcher projects={projects} workspaces={workspaces} currentId={projectId} />
            <SidebarNav projectId={projectId} onNavigate={() => setOpen(false)} />
            <div className="mt-auto">
              <UserMenu user={user} />
            </div>
          </div>
        </SheetContent>
      </Sheet>
      <Logo className="text-sm" />
    </div>
  );
}
