'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ClientApiError, clientApi } from '@/lib/client-api';

type Mode = 'login' | 'signup';

const copy: Record<Mode, { title: string; subtitle: string; cta: string }> = {
  login: {
    title: 'Welcome back',
    subtitle: 'Sign in to see what your users are doing.',
    cta: 'Sign in',
  },
  signup: {
    title: 'Create your account',
    subtitle: 'Start learning which features people actually use.',
    cta: 'Create account',
  },
};

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      email: String(form.get('email') ?? '').trim(),
      password: String(form.get('password') ?? ''),
      ...(mode === 'signup' ? { name: String(form.get('name') ?? '').trim() } : {}),
    };
    setPending(true);
    setError(null);
    try {
      await clientApi(`/api/auth/${mode}`, { body });
      router.replace('/');
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ClientApiError && err.status < 500
          ? err.message
          : 'Clicklore is not reachable right now. Try again in a moment.',
      );
      setPending(false);
    }
  }

  const c = copy[mode];
  return (
    <div className="rounded-xl border bg-card/80 p-6 shadow-sm backdrop-blur-sm">
      <div className="mb-6 space-y-1 text-center">
        <h1 className="text-lg font-semibold tracking-tight">{c.title}</h1>
        <p className="text-sm text-muted-foreground">{c.subtitle}</p>
      </div>
      <form onSubmit={onSubmit} className="space-y-4" noValidate={false}>
        {mode === 'signup' && (
          <Field label="Name" name="name" autoComplete="name" placeholder="Ada Lovelace" />
        )}
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@company.com"
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          minLength={mode === 'signup' ? 8 : undefined}
          placeholder={mode === 'signup' ? 'At least 8 characters' : undefined}
        />
        {error && (
          <p role="alert" className="rounded-md bg-friction-soft px-3 py-2 text-sm text-friction">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? 'Please wait…' : c.cta}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        {mode === 'login' ? (
          <>
            New to Clicklore?{' '}
            <Link href="/signup" className="font-medium text-foreground hover:underline">
              Create an account
            </Link>
          </>
        ) : (
          <>
            Already have an account?{' '}
            <Link href="/login" className="font-medium text-foreground hover:underline">
              Sign in
            </Link>
          </>
        )}
      </p>
    </div>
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
      <Input id={name} name={name} required {...props} />
    </div>
  );
}
