'use client';

import type { ProjectWithStatus } from '@clicklore/protocol/api';
import { Moon, Sparkles, Sun } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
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
import { useShortcutHint } from './shortcut';

/** The ⌘K dialog itself; loaded on first open (see `CommandMenu`), so cmdk stays out of page JS. */
export function CommandPalette({
  open,
  onOpenChange,
  projects,
  projectId,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  projects: ProjectWithStatus[];
  projectId: number;
}) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const askHint = useShortcutHint('J');

  function go(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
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
              onOpenChange(false);
              window.dispatchEvent(new Event(ASK_WIDGET_TOGGLE));
            }}
          >
            <Sparkles />
            Ask AI in a side panel
            <CommandShortcut>{askHint}</CommandShortcut>
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Preferences">
          <CommandItem
            onSelect={() => {
              setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
              onOpenChange(false);
            }}
          >
            {resolvedTheme === 'dark' ? <Sun /> : <Moon />}
            Switch to {resolvedTheme === 'dark' ? 'light' : 'dark'} theme
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
