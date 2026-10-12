'use client';

import type { ProjectWithStatus } from '@clicklore/protocol/api';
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
import { cn } from '@/lib/utils';

export function ProjectSwitcher({
  projects,
  currentId,
}: {
  projects: ProjectWithStatus[];
  currentId: number;
}) {
  const [creating, setCreating] = useState(false);
  const current = projects.find((p) => p.id === currentId);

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
          <span className="min-w-0 flex-1 truncate font-medium">{current?.name ?? 'Project'}</span>
          <ChevronsUpDown className="size-3.5 text-muted-foreground" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
        >
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            Projects
          </DropdownMenuLabel>
          {projects.map((p) => (
            <DropdownMenuItem key={p.id} asChild>
              <Link href={`/p/${p.id}`} className="gap-2">
                <ProjectAvatar name={p.name} />
                <span className="flex-1 truncate">{p.name}</span>
                {p.id === currentId && <Check className="size-3.5 text-ember" />}
              </Link>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setCreating(true)} className="gap-2">
            <Plus className="size-3.5" />
            New project
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>One project per app you want to understand.</DialogDescription>
          </DialogHeader>
          <CreateProjectForm onCreated={() => setCreating(false)} />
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
