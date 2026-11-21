'use client';

import type {
  CreatedInvite,
  CreateInviteRequest,
  Invite,
  InviteRole,
  Role,
  UpdateMemberRequest,
  UpdateWorkspaceRequest,
  Workspace,
  WorkspaceMember,
} from '@clicklore/protocol/api';
import { Link2, LogOut, UserPlus, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { CopyButton } from '@/components/copy-button';
import { LocalTime } from '@/components/time';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiRequestError } from '@/lib/api-error';
import { clientApi } from '@/lib/client-api';
import { canManage, ROLE_HELP, ROLE_LABEL } from '@/lib/roles';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiRequestError ? err.message : fallback;
}

export function WorkspaceNameForm({ workspace }: { workspace: Workspace }) {
  const router = useRouter();
  const [name, setName] = useState(workspace.name);
  const [pending, setPending] = useState(false);
  const dirty = name.trim() !== workspace.name && name.trim().length > 0;

  if (!canManage(workspace.role)) return <p className="text-[13px]">{workspace.name}</p>;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      await clientApi(`/api/workspaces/${workspace.id}`, {
        method: 'PATCH',
        body: { name: name.trim() } satisfies UpdateWorkspaceRequest,
      });
      toast.success('Workspace renamed');
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not rename the workspace'));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="flex max-w-md gap-2">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Workspace name"
        className="h-8"
      />
      <Button type="submit" size="sm" variant="outline" disabled={!dirty || pending}>
        Save
      </Button>
    </form>
  );
}

/**
 * Members with their roles. The controls mirror the server's rules (only owners touch owners,
 * the last owner stays) so nobody is offered a change that would be refused; the server decides.
 */
export function MemberList({
  workspace,
  members,
  currentUserId,
}: {
  workspace: Workspace;
  members: WorkspaceMember[];
  currentUserId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const owners = members.filter((m) => m.role === 'owner').length;
  const actorOwner = workspace.role === 'owner';
  const manage = canManage(workspace.role);

  async function run(userId: string, action: () => Promise<unknown>, done: string) {
    setBusy(userId);
    try {
      await action();
      toast.success(done);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Something went wrong'));
    } finally {
      setBusy(null);
    }
  }

  const setRole = (member: WorkspaceMember, role: Role) =>
    run(
      member.userId,
      () =>
        clientApi(`/api/workspaces/${workspace.id}/members/${member.userId}`, {
          method: 'PATCH',
          body: { role } satisfies UpdateMemberRequest,
        }),
      `${member.name || member.email} is now ${role === 'member' ? 'a' : 'an'} ${role}`,
    );

  const remove = (member: WorkspaceMember) =>
    run(
      member.userId,
      () =>
        clientApi(`/api/workspaces/${workspace.id}/members/${member.userId}`, {
          method: 'DELETE',
        }),
      `${member.name || member.email} was removed`,
    );

  async function leave() {
    setBusy(currentUserId);
    try {
      await clientApi(`/api/workspaces/${workspace.id}/members/${currentUserId}`, {
        method: 'DELETE',
      });
      toast.success(`You left ${workspace.name}`);
      router.replace('/');
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not leave the workspace'));
      setBusy(null);
    }
  }

  return (
    <ul className="divide-y rounded-md border">
      {members.map((m) => {
        const self = m.userId === currentUserId;
        const touchable = manage && !self && (actorOwner || m.role !== 'owner');
        const lastOwner = m.role === 'owner' && owners <= 1;
        const roles: Role[] = actorOwner ? ['owner', 'admin', 'member'] : ['admin', 'member'];
        return (
          <li key={m.userId} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium">
                {m.name || m.email}
                {self && <span className="font-normal text-muted-foreground"> (you)</span>}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {m.email} · joined <LocalTime iso={m.joinedAt} format="date" />
              </p>
            </div>
            {touchable && !lastOwner ? (
              <Select
                value={m.role}
                onValueChange={(role) => setRole(m, role as Role)}
                disabled={busy === m.userId}
              >
                <SelectTrigger size="sm" className="w-28" aria-label={`Role of ${m.email}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Badge variant={m.role === 'owner' ? 'ember' : 'muted'}>{ROLE_LABEL[m.role]}</Badge>
            )}
            {touchable && !lastOwner && (
              <Confirm
                title={`Remove ${m.name || m.email}?`}
                description={`They lose access to every project in ${workspace.name} right away. Their account stays; invite them again to bring them back.`}
                action="Remove"
                onConfirm={() => remove(m)}
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${m.email}`}
                  disabled={busy === m.userId}
                >
                  <X />
                </Button>
              </Confirm>
            )}
            {self &&
              (lastOwner ? (
                <span
                  className="text-xs text-muted-foreground"
                  title="A workspace needs an owner. Make someone else an owner to leave."
                >
                  Only owner
                </span>
              ) : (
                <Confirm
                  title={`Leave ${workspace.name}?`}
                  description="You lose access to its projects. Someone has to invite you again to come back."
                  action="Leave"
                  onConfirm={leave}
                >
                  <Button variant="ghost" size="sm" disabled={busy === m.userId}>
                    <LogOut />
                    Leave
                  </Button>
                </Confirm>
              ))}
          </li>
        );
      })}
    </ul>
  );
}

const EXPIRY_DAYS = [1, 7, 30] as const;

/** Creating an invite link (shown once) and the list of open ones. */
export function Invites({ workspace, invites }: { workspace: Workspace; invites: Invite[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<InviteRole>('member');
  const [days, setDays] = useState<number>(7);
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<CreatedInvite | null>(null);

  function reset(next: boolean) {
    setOpen(next);
    if (!next) {
      setCreated(null);
      setEmail('');
      setRole('member');
      setDays(7);
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const body: CreateInviteRequest = {
        role,
        expiresInDays: days,
        ...(email.trim() && { email: email.trim() }),
      };
      setCreated(
        await clientApi<CreatedInvite>(`/api/workspaces/${workspace.id}/invites`, { body }),
      );
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not create the invite'));
    } finally {
      setPending(false);
    }
  }

  async function revoke(invite: Invite) {
    try {
      await clientApi(`/api/workspaces/${workspace.id}/invites/${invite.id}`, {
        method: 'DELETE',
      });
      toast.success('Invite revoked');
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not revoke the invite'));
    }
  }

  return (
    <div className="space-y-3">
      <Dialog open={open} onOpenChange={reset}>
        <DialogTrigger asChild>
          <Button size="sm" variant="outline">
            <UserPlus />
            Invite people
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-md">
          {created ? (
            <>
              <DialogHeader>
                <DialogTitle>Invite link ready</DialogTitle>
                <DialogDescription>
                  Send this link to the person yourself; Clicklore doesn’t send email. It works once
                  and is shown only now.
                </DialogDescription>
              </DialogHeader>
              <div className="flex h-9 min-w-0 items-center gap-2 rounded-md border bg-muted/40 pr-1 pl-3 font-mono text-xs">
                <span className="truncate">{created.url}</span>
                <CopyButton value={created.url} label="Copy link" className="ml-auto" />
              </div>
              <p className="text-xs text-muted-foreground">
                Joins as {created.invite.role === 'admin' ? 'an admin' : 'a member'}
                {created.invite.email && <>, only for {created.invite.email}</>}, valid until{' '}
                <LocalTime iso={created.invite.expiresAt} />.
              </p>
              <DialogFooter>
                <DialogClose asChild>
                  <Button size="sm">Done</Button>
                </DialogClose>
              </DialogFooter>
            </>
          ) : (
            <form onSubmit={create} className="space-y-4">
              <DialogHeader>
                <DialogTitle>Invite to {workspace.name}</DialogTitle>
                <DialogDescription>
                  You get a one-time link to share. Whoever opens it can join (signing up first if
                  needed), even when signup is closed on this server.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Role</Label>
                <Select value={role} onValueChange={(v) => setRole(v as InviteRole)}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(['member', 'admin'] as const).map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROLE_LABEL[r]}: {ROLE_HELP[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-email" className="text-xs text-muted-foreground">
                  Email (optional: only this address can use the link)
                </Label>
                <Input
                  id="invite-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teammate@company.com"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Expires after</Label>
                <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPIRY_DAYS.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {d === 1 ? '1 day' : `${d} days`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <DialogFooter>
                <Button type="submit" size="sm" disabled={pending}>
                  <Link2 />
                  {pending ? 'Creating…' : 'Create link'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {invites.length > 0 && (
        <ul className="divide-y rounded-md border">
          {invites.map((inv) => (
            <li key={inv.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1 text-xs">
                <p className="truncate text-[13px]">
                  {inv.email ?? 'Anyone with the link'}{' '}
                  <span className="text-muted-foreground">
                    as {ROLE_LABEL[inv.role].toLowerCase()}
                  </span>
                </p>
                <p className="truncate text-muted-foreground">
                  {inv.createdBy ? `by ${inv.createdBy} · ` : ''}expires{' '}
                  <LocalTime iso={inv.expiresAt} />
                </p>
              </div>
              <Confirm
                title="Revoke this invite?"
                description="The link stops working. Nobody has to be removed: it was not used yet."
                action="Revoke"
                onConfirm={() => revoke(inv)}
              >
                <Button variant="ghost" size="sm">
                  Revoke
                </Button>
              </Confirm>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Confirm({
  title,
  description,
  action,
  onConfirm,
  children,
}: {
  title: string;
  description: string;
  action: string;
  onConfirm: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" size="sm">
              Cancel
            </Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="destructive" size="sm" onClick={onConfirm}>
              {action}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
