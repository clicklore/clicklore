'use client';

import type { ChangePasswordRequest } from '@clicklore/protocol/api';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiRequestError } from '@/lib/api-error';
import { clientApi } from '@/lib/client-api';

export function PasswordForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body: ChangePasswordRequest = {
      currentPassword: String(data.get('currentPassword') ?? ''),
      newPassword: String(data.get('newPassword') ?? ''),
    };
    if (body.newPassword !== String(data.get('confirmPassword') ?? '')) {
      setError('The new passwords don’t match.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await clientApi('/api/auth/password', { body });
      form.reset();
      toast.success('Password changed. Other sessions were signed out.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not change the password.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="max-w-sm space-y-3">
      <Field label="Current password" name="currentPassword" autoComplete="current-password" />
      <Field
        label="New password"
        name="newPassword"
        autoComplete="new-password"
        minLength={8}
        placeholder="At least 8 characters"
      />
      <Field
        label="Repeat new password"
        name="confirmPassword"
        autoComplete="new-password"
        minLength={8}
      />
      {error && (
        <p role="alert" className="rounded-md bg-friction-soft px-3 py-2 text-sm text-friction">
          {error}
        </p>
      )}
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? 'Saving…' : 'Change password'}
      </Button>
    </form>
  );
}

function Field({
  label,
  name,
  ...props
}: { label: string; name: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Input id={name} name={name} type="password" required className="h-8" {...props} />
    </div>
  );
}
