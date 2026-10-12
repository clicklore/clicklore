import type { LiveCategory } from '@clicklore/protocol/api';
import {
  Bug,
  Compass,
  Flame,
  type LucideIcon,
  MousePointerClick,
  TextCursorInput,
  UserRound,
} from 'lucide-react';

export interface CategoryMeta {
  label: string;
  icon: LucideIcon;
  /** CSS color for the icon and chip swatch */
  color: string;
}

/** Feed order of the filter chips. */
export const LIVE_CATEGORIES: readonly LiveCategory[] = [
  'interaction',
  'navigation',
  'input',
  'friction',
  'error',
  'session',
];

export const CATEGORY_META: Readonly<Record<LiveCategory, CategoryMeta>> = {
  interaction: { label: 'Clicks', icon: MousePointerClick, color: 'var(--ember)' },
  navigation: { label: 'Pages', icon: Compass, color: 'var(--chart-2)' },
  input: { label: 'Inputs', icon: TextCursorInput, color: 'var(--usage)' },
  friction: { label: 'Friction', icon: Flame, color: 'var(--friction)' },
  error: { label: 'Errors', icon: Bug, color: 'oklch(0.55 0.17 12)' },
  session: { label: 'Sessions', icon: UserRound, color: 'var(--chart-3)' },
};

/** Categories that mean something went wrong; "Problems only" shows just these. */
export const PROBLEM_CATEGORIES: ReadonlySet<LiveCategory> = new Set(['friction', 'error']);
