'use client';

import type { ProjectWithStatus } from '@clicklore/protocol/api';
import { Moon, Search, Sparkles, Sun } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { ASK_WIDGET_TOGGLE } from '@/components/assistant/ask-widget';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';
import { NAV_ITEMS } from './nav';
import { ProjectAvatar } from './project-switcher';

/** ⌘K / Ctrl+K palette: jump between pages and projects, toggle theme. */
export function CommandMenu({
  projects,
  projectId,
}: {
  projects: ProjectWithStatus[];
  projectId: number;
}) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((o) => !o);
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  function go(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none"
      >
        <Search className="size-4" strokeWidth={1.8} />
        <span className="flex-1 text-left">Jump to…</span>
        <kbd className="rounded border bg-background px-1 font-mono text-[10px]">⌘K</kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Jump to"
        description="Pages and projects"
      >
        <CommandInput placeholder="Where to?" />
        <CommandList>
          <CommandEmpty>No results.</CommandEmpty>
          <CommandGroup heading="Pages">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <CommandItem
                  key={item.label}
                  onSelect={() =>
                    go(item.segment ? `/p/${projectId}/${item.segment}` : `/p/${projectId}`)
                  }
                >
                  <Icon />
                  {item.label}
                </CommandItem>
              );
            })}
          </CommandGroup>
          {projects.length > 1 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Projects">
                {projects.map((p) => (
                  <CommandItem
                    key={p.id}
                    value={`project ${p.name}`}
                    onSelect={() => go(`/p/${p.id}`)}
                  >
                    <ProjectAvatar name={p.name} />
                    {p.name}
                    {p.id === projectId && <CommandShortcut>current</CommandShortcut>}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
          <CommandSeparator />
          <CommandGroup heading="Assistant">
            <CommandItem
              onSelect={() => {
                setOpen(false);
                window.dispatchEvent(new Event(ASK_WIDGET_TOGGLE));
              }}
            >
              <Sparkles />
              Ask AI in a side panel
              <CommandShortcut>⌘J</CommandShortcut>
            </CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Preferences">
            <CommandItem
              onSelect={() => {
                setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
                setOpen(false);
              }}
            >
              {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
              Switch to {resolvedTheme === 'dark' ? 'light' : 'dark'} theme
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
