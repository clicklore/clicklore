'use client';

import type { LoginRequest, SignupRequest } from '@clicklore/protocol/api';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiRequestError } from '@/lib/api-error';
import { clientApi } from '@/lib/client-api';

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

export function AuthForm({
  mode,
  next,
  signupOpen = true,
  bootstrap = false,
  invite,
}: {
  mode: Mode;
  /** where to go after signing in: a same-origin path, already validated by the page */
  next: string | null;
  /** whether the server accepts new accounts (hides the signup link on the login page) */
  signupOpen?: boolean;
  /** no account exists yet: signing up creates the server's owner */
  bootstrap?: boolean;
  /**
   * Shown on the invite page: signup sends the invite token (the account joins that workspace),
   * the email can be fixed by the invite, and the two forms switch in place instead of linking
   * to /login and /signup. `onDone` runs instead of the redirect.
   */
  invite?: {
    token: string;
    email: string | null;
    workspaceName: string;
    onSwitch: () => void;
    onDone: () => Promise<void>;
  };
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const login: LoginRequest = {
      email: String(form.get('email') ?? '').trim(),
      password: String(form.get('password') ?? ''),
    };
    const body: LoginRequest | SignupRequest =
      mode === 'signup'
        ? {
            ...login,
            name: String(form.get('name') ?? '').trim(),
            ...(invite && { invite: invite.token }),
          }
        : login;
    setPending(true);
    setError(null);
    try {
      // A wrong password is a 401 too: show it here instead of redirecting to /login.
      await clientApi(`/api/auth/${mode}`, { body, redirectOnUnauthorized: false });
      if (invite) {
        await invite.onDone();
        return;
      }
      router.replace(next ?? '/');
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiRequestError && err.status < 500
          ? err.message
          : 'Clicklore is not reachable right now. Try again in a moment.',
      );
      setPending(false);
    }
  }

  const c = invite
    ? {
        ...copy[mode],
        title: `Join ${invite.workspaceName}`,
        subtitle:
          mode === 'signup'
            ? 'Create your account to accept the invite.'
            : 'Sign in to accept the invite with your existing account.',
        cta: mode === 'signup' ? 'Create account and join' : 'Sign in and join',
      }
    : mode === 'signup' && bootstrap
      ? {
          ...copy.signup,
          title: 'Create the owner account',
          subtitle: 'This Clicklore server has no accounts yet. The first one becomes its owner.',
        }
      : copy[mode];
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
          {...(invite?.email && { defaultValue: invite.email, readOnly: true })}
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
        {invite ? (
          <>
            {mode === 'signup' ? 'Already have an account? ' : 'New to Clicklore? '}
            <button
              type="button"
              onClick={invite.onSwitch}
              className="font-medium text-foreground hover:underline"
            >
              {mode === 'signup' ? 'Sign in instead' : 'Create an account'}
            </button>
          </>
        ) : mode === 'login' && bootstrap ? (
          <>
            No account exists yet.{' '}
            <Link
              href={withNext('/signup', next)}
              className="font-medium text-foreground hover:underline"
            >
              Create the owner account
            </Link>
          </>
        ) : mode === 'login' && !signupOpen ? (
          'Got an invite link? Open it to join. Otherwise ask the server administrator for an account.'
        ) : mode === 'login' ? (
          <>
            New to Clicklore?{' '}
            <Link
              href={withNext('/signup', next)}
              className="font-medium text-foreground hover:underline"
            >
              Create an account
            </Link>
          </>
        ) : (
          <>
            Already have an account?{' '}
            <Link
              href={withNext('/login', next)}
              className="font-medium text-foreground hover:underline"
            >
              Sign in
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

function withNext(href: string, next: string | null): string {
  return next ? `${href}?next=${encodeURIComponent(next)}` : href;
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
