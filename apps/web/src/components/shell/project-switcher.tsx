'use client';

import type { ProjectWithStatus, Workspace } from '@clicklore/protocol/api';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CreateProjectForm } from '@/components/create-project-form';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { canManage } from '@/lib/roles';
import { cn } from '@/lib/utils';

export function ProjectSwitcher({
  projects,
  workspaces,
  currentId,
}: {
  projects: ProjectWithStatus[];
  workspaces: Workspace[];
  currentId: number;
}) {
  const [creating, setCreating] = useState(false);
  const current = projects.find((p) => p.id === currentId);
  const currentWorkspace = workspaces.find((w) => w.id === current?.workspaceId);
  // New projects go to the current workspace when the user may create them there, otherwise to
  // the first workspace they manage; members of a single workspace get no "New project".
  const target =
    currentWorkspace && canManage(currentWorkspace.role)
      ? currentWorkspace
      : workspaces.find((w) => canManage(w.role));
  // projects grouped by workspace, in the order of the user's workspaces
  const groups = workspaces
    .map((w) => ({ workspace: w, projects: projects.filter((p) => p.workspaceId === w.id) }))
    .filter((g) => g.projects.length > 0);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-md border bg-background px-2 text-left text-[13px] shadow-xs transition-colors',
            'hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          )}
        >
          <ProjectAvatar name={current?.name ?? '?'} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{current?.name ?? 'Project'}</span>
            {currentWorkspace && (
              <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                {currentWorkspace.name}
              </span>
            )}
          </span>
          <ChevronsUpDown className="size-3.5 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
        >
          {groups.map((g, index) => (
            <div key={g.workspace.id}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel className="truncate text-xs font-normal text-muted-foreground">
                {g.workspace.name}
              </DropdownMenuLabel>
              {g.projects.map((p) => (
                <DropdownMenuItem key={p.id} asChild>
                  <Link href={`/p/${p.id}`} className="gap-2">
                    <ProjectAvatar name={p.name} />
                    <span className="flex-1 truncate">{p.name}</span>
                    {p.id === currentId && <Check className="size-3.5 text-ember" />}
                  </Link>
                </DropdownMenuItem>
              ))}
            </div>
          ))}
          {target && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setCreating(true)} className="gap-2">
                <Plus className="size-3.5" />
                New project
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>
              One project per app you want to understand
              {target && workspaces.length > 1 ? `, in ${target.name}` : ''}.
            </DialogDescription>
          </DialogHeader>
          <CreateProjectForm workspaceId={target?.id} onCreated={() => setCreating(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ProjectAvatar({ name }: { name: string }) {
  return (
    <span className="grid size-5 shrink-0 place-items-center rounded bg-ember-soft text-[10px] font-semibold text-ember-strong uppercase dark:text-ember">
      {name.trim().charAt(0) || '?'}
    </span>
  );
}
