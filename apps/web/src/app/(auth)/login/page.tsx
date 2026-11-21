import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth/auth-form';
import { safeNextPath } from '@/lib/login';
import { first, type SearchParams } from '@/lib/params';
import { getSignupState } from '@/lib/signup';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [{ next }, signup] = await Promise.all([searchParams, getSignupState()]);
  return (
    <AuthForm
      mode="login"
      next={safeNextPath(first(next))}
      // unknown (API unreachable): keep the link, the signup page explains
      signupOpen={signup?.open ?? true}
      bootstrap={signup?.bootstrap ?? false}
    />
  );
}
