import {
  Activity,
  FileText,
  Flame,
  type LucideIcon,
  MousePointerClick,
  Radio,
  Settings,
  Sparkles,
  TextCursorInput,
  Users,
} from 'lucide-react';

export interface NavItem {
  label: string;
  /** path segment after /p/[projectId] ('' for overview) */
  segment: string;
  icon: LucideIcon;
  /** whether the page uses the ?range= param */
  ranged: boolean;
}

export const NAV_ITEMS: readonly NavItem[] = [
  { label: 'Overview', segment: '', icon: Activity, ranged: true },
  { label: 'Live', segment: 'live', icon: Radio, ranged: false },
  { label: 'Features', segment: 'features', icon: MousePointerClick, ranged: true },
  { label: 'Friction', segment: 'friction', icon: Flame, ranged: true },
  { label: 'People', segment: 'people', icon: Users, ranged: true },
  { label: 'Pages', segment: 'pages', icon: FileText, ranged: true },
  { label: 'Inputs', segment: 'inputs', icon: TextCursorInput, ranged: true },
  { label: 'Ask AI', segment: 'ask', icon: Sparkles, ranged: false },
  { label: 'Settings', segment: 'settings', icon: Settings, ranged: false },
];
