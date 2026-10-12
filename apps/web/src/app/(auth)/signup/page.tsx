import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth/auth-form';
import { safeNextPath } from '@/lib/login';
import { first, type SearchParams } from '@/lib/params';

export const metadata: Metadata = { title: 'Create account' };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { next } = await searchParams;
  return <AuthForm mode="signup" next={safeNextPath(first(next))} />;
}
