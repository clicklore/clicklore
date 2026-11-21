import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthForm } from '@/components/auth/auth-form';
import { safeNextPath } from '@/lib/login';
import { first, type SearchParams } from '@/lib/params';
import { getSignupState } from '@/lib/signup';

export const metadata: Metadata = { title: 'Create account' };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [{ next }, signup] = await Promise.all([searchParams, getSignupState()]);
  const nextPath = safeNextPath(first(next));
  if (signup && !signup.open)
    return <SignupClosed next={nextPath} firstUser={signup.mode === 'first-user'} />;
  return <AuthForm mode="signup" next={nextPath} bootstrap={signup?.bootstrap ?? false} />;
}

function SignupClosed({ next, firstUser }: { next: string | null; firstUser: boolean }) {
  return (
    <div className="rounded-xl border bg-card/80 p-6 text-center shadow-sm backdrop-blur-sm">
      <h1 className="text-lg font-semibold tracking-tight">Signup is closed</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {firstUser
          ? 'This Clicklore server already has an owner, and new accounts can’t be created here. Ask them for an invite link.'
          : 'This Clicklore server doesn’t accept new accounts. Ask its administrator for an invite link.'}
      </p>
      <p className="mt-6 text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link
          href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'}
          className="font-medium text-foreground hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
