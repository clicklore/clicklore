'use client';

import { useHydrated } from '@/lib/use-hydrated';

function isApple(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform || nav.platform || '');
}

/**
 * Hint for a ⌘/Ctrl shortcut: "⌘K" on Apple platforms, "Ctrl K" elsewhere. The server render
 * (and hydration) show ⌘; other platforms switch right after.
 */
export function useShortcutHint(key: string): string {
  const hydrated = useHydrated();
  return !hydrated || isApple() ? `⌘${key}` : `Ctrl ${key}`;
}
