'use client';

import { usePathname } from 'next/navigation';
import { TabLinks } from '@/components/tab-links';

/** Project / Team / Account tabs under Settings. */
export function SettingsTabs({ base }: { base: string }) {
  const pathname = usePathname();
  const root = `${base}/settings`;
  const tabs = [
    { label: 'Project', href: root },
    { label: 'Team', href: `${root}/team` },
    { label: 'Account', href: `${root}/account` },
  ];
  return (
    <TabLinks className="mb-5" tabs={tabs.map((t) => ({ ...t, active: pathname === t.href }))} />
  );
}
