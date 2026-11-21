'use client';

import type {
  AcceptInviteResponse,
  InvitePreview,
  InviteTokenRequest,
  ProjectsResponse,
} from '@clicklore/protocol/api';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AuthForm } from '@/components/auth/auth-form';
import { Button } from '@/components/ui/button';
import { ApiRequestError } from '@/lib/api-error';
import { clientApi } from '@/lib/client-api';

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; token: string; preview: InvitePreview };

/**
 * The invite link is `/invite#<token>`: the token sits in the fragment, which browsers never send
 * to a server, and goes to the API only in request bodies, so it stays out of access logs.
 */
export function InviteFlow() {
  const router = useRouter();
  const [authMode, setAuthMode] = useState<'signup' | 'login'>('signup');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = decodeURIComponent(window.location.hash.slice(1));
    if (!token) {
      setState({
        kind: 'error',
        message: 'This page needs the full invite link. Open the link you were sent again.',
      });
      return;
    }
    try {
      const body: InviteTokenRequest = { token };
      const preview = await clientApi<InvitePreview>('/api/invites/preview', {
        body,
        redirectOnUnauthorized: false,
      });
      setState({ kind: 'ready', token, preview });
    } catch (err) {
      setState({ kind: 'error', message: messageOf(err) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** After joining: open the joined workspace's first project. */
  const open = useCallback(
    async (workspaceId: string) => {
      const { projects } = await clientApi<ProjectsResponse>('/api/projects').catch(() => ({
        projects: [],
      }));
      const first = projects.find((p) => p.workspaceId === workspaceId);
      router.replace(first ? `/p/${first.id}` : '/');
      router.refresh();
    },
    [router],
  );

  const accept = useCallback(
    async (token: string) => {
      const body: InviteTokenRequest = { token };
      const joined = await clientApi<AcceptInviteResponse>('/api/invites/accept', { body });
      await open(joined.workspace.id);
    },
    [open],
  );

  if (state.kind === 'loading') {
    return <Card title="Opening invite…" />;
  }
  if (state.kind === 'error') {
    return (
      <Card title="This invite can’t be used" description={state.message}>
        <Button asChild variant="outline" className="w-full">
          <Link href="/login">Go to sign in</Link>
        </Button>
      </Card>
    );
  }

  const { token, preview } = state;
  const role = preview.role === 'admin' ? 'an admin' : 'a member';
  const invitedBy = preview.invitedBy ? `${preview.invitedBy} invited you` : 'You are invited';

  if (!preview.user) {
    return (
      <AuthForm
        key={authMode}
        mode={authMode}
        next={null}
        invite={{
          token,
          email: preview.email,
          workspaceName: preview.workspace.name,
          onSwitch: () => setAuthMode(authMode === 'signup' ? 'login' : 'signup'),
          // signup through the invite has joined already; a sign-in still has to accept
          onDone: async () => {
            if (authMode === 'login') await accept(token);
            else await open(preview.workspace.id);
          },
        }}
      />
    );
  }

  const user = preview.user;
  const signOut = async () => {
    await clientApi('/api/auth/logout', { method: 'POST', redirectOnUnauthorized: false }).catch(
      () => undefined,
    );
    setState({ kind: 'loading' });
    await load();
  };

  if (preview.alreadyMember) {
    return (
      <Card
        title={`You’re already in ${preview.workspace.name}`}
        description={`Signed in as ${user.email}. The invite stays unused, so it can go to someone else.`}
      >
        <Button className="w-full" onClick={() => open(preview.workspace.id)}>
          Open the dashboard
        </Button>
      </Card>
    );
  }

  const wrongEmail = preview.email !== null && preview.email !== user.email.toLowerCase();
  return (
    <Card
      title={`Join ${preview.workspace.name}`}
      description={`${invitedBy} to join as ${role}. You’ll see every project in this workspace.`}
    >
      <p className="text-center text-sm text-muted-foreground">
        Signed in as <span className="font-medium text-foreground">{user.email}</span>
      </p>
      {wrongEmail && (
        <p role="alert" className="rounded-md bg-friction-soft px-3 py-2 text-sm text-friction">
          This invite is for {preview.email}. Sign out and use that address.
        </p>
      )}
      {joinError && (
        <p role="alert" className="rounded-md bg-friction-soft px-3 py-2 text-sm text-friction">
          {joinError}
        </p>
      )}
      <Button
        className="w-full"
        disabled={joining || wrongEmail}
        onClick={async () => {
          setJoining(true);
          setJoinError(null);
          try {
            await accept(token);
          } catch (err) {
            setJoinError(messageOf(err));
            setJoining(false);
          }
        }}
      >
        {joining ? 'Joining…' : `Join ${preview.workspace.name}`}
      </Button>
      <button
        type="button"
        onClick={signOut}
        className="w-full text-center text-sm text-muted-foreground hover:text-foreground hover:underline"
      >
        Not you? Sign out
      </button>
    </Card>
  );
}

function messageOf(err: unknown): string {
  return err instanceof ApiRequestError && err.status < 500
    ? err.message
    : 'Clicklore is not reachable right now. Try again in a moment.';
}

function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card/80 p-6 shadow-sm backdrop-blur-sm">
      <div className="space-y-1 text-center">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="mt-6 space-y-3">{children}</div>}
    </div>
  );
}
