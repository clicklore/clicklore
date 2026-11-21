'use client';

import type { CreateProjectRequest, Project } from '@clicklore/protocol/api';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiRequestError } from '@/lib/api-error';
import { clientApi } from '@/lib/client-api';

export function CreateProjectForm({
  workspaceId,
  onCreated,
}: {
  /** where to create it; the server picks the user's first managed workspace when unset */
  workspaceId?: string;
  onCreated?: () => void;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
    if (!name) return;
    setPending(true);
    setError(null);
    try {
      const body: CreateProjectRequest = { name, ...(workspaceId && { workspaceId }) };
      const project = await clientApi<Project>('/api/projects', { body });
      onCreated?.();
      router.push(`/p/${project.id}/settings`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not create the project.');
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="project-name" className="text-xs text-muted-foreground">
          Project name
        </Label>
        <Input id="project-name" name="name" placeholder="BugBash dashboard" required autoFocus />
      </div>
      {error && <p className="text-sm text-friction">{error}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {pending ? 'Creating…' : 'Create project'}
      </Button>
    </form>
  );
}
