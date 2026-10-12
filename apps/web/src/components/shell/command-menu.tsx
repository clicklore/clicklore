'use client';

import type { ProjectWithStatus } from '@clicklore/protocol/api';
import { Search } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { useShortcutHint } from './shortcut';

const CommandPalette = dynamic(() => import('./command-palette').then((m) => m.CommandPalette), {
  ssr: false,
});

/** ⌘K / Ctrl+K palette: jump between pages and projects, toggle theme. */
export function CommandMenu({
  projects,
  projectId,
}: {
  projects: ProjectWithStatus[];
  projectId: number;
}) {
  const [open, setOpen] = useState(false);
  // Mounted on first open and kept, so closing still animates.
  const [used, setUsed] = useState(false);
  const hint = useShortcutHint('K');

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setUsed(true);
        setOpen((o) => !o);
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setUsed(true);
          setOpen(true);
        }}
        aria-keyshortcuts="Meta+K Control+K"
        className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
      >
        <Search className="size-4" strokeWidth={1.8} />
        <span className="flex-1 text-left">Jump to…</span>
        <kbd className="rounded border bg-background px-1 font-mono text-[10px]">{hint}</kbd>
      </button>
      {used && (
        <CommandPalette
          open={open}
          onOpenChange={setOpen}
          projects={projects}
          projectId={projectId}
        />
      )}
    </>
  );
}
