import type { Metadata } from 'next';
import { PasswordForm } from '@/components/settings/password-form';
import { SettingsSection } from '@/components/settings/settings-section';
import { getMe } from '@/lib/project';

export const metadata: Metadata = { title: 'Account' };

export default async function AccountPage() {
  const { user } = await getMe();
  return (
    <div className="max-w-4xl space-y-4">
      <SettingsSection title="Signed in as">
        <p className="text-[13px] font-medium">{user.name}</p>
        <p className="text-xs text-muted-foreground">{user.email}</p>
      </SettingsSection>
      <SettingsSection
        title="Password"
        description="Changing it signs you out everywhere else (other browsers and devices)."
      >
        <PasswordForm />
      </SettingsSection>
    </div>
  );
}
