'use client';

import type { Project, UpdateProjectRequest } from '@clicklore/protocol/api';
import { Plus, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { CopyButton } from '@/components/copy-button';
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
import { ApiRequestError } from '@/lib/api-error';
import { clientApi } from '@/lib/client-api';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiRequestError ? err.message : fallback;
}

export function ProjectNameForm({
  project,
  readOnly = false,
}: {
  project: Project;
  /** members see the name without a form */
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [pending, setPending] = useState(false);
  const dirty = name.trim() !== project.name && name.trim().length > 0;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      await clientApi(`/api/projects/${project.id}`, {
        method: 'PATCH',
        body: { name: name.trim() } satisfies UpdateProjectRequest,
      });
      toast.success('Project renamed');
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not rename the project'));
    } finally {
      setPending(false);
    }
  }

  if (readOnly) return <p className="text-[13px]">{project.name}</p>;

  return (
    <form onSubmit={save} className="flex max-w-md gap-2">
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Project name"
        className="h-8"
      />
      <Button type="submit" size="sm" variant="outline" disabled={!dirty || pending}>
        Save
      </Button>
    </form>
  );
}

export function IngestKey({
  project,
  readOnly = false,
}: {
  project: Project;
  /** members can copy the key but not rotate it */
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function rotate() {
    setPending(true);
    try {
      await clientApi(`/api/projects/${project.id}/rotate-key`, { method: 'POST' });
      toast.success('Key rotated. Update your snippet.');
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not rotate the key'));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border bg-muted/40 pr-1 pl-3 font-mono text-xs sm:max-w-md">
        <span className="truncate">{project.key}</span>
        <CopyButton value={project.key} label="Copy key" className="ml-auto" />
      </div>
      {!readOnly && (
        <Dialog>
          <DialogTrigger asChild>
            <Button size="sm" variant="outline" disabled={pending}>
              <RefreshCw />
              Rotate
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Rotate ingest key?</DialogTitle>
              <DialogDescription>
                The current key stops working immediately. Apps using it will stop sending events
                until you deploy the new key.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" size="sm">
                  Cancel
                </Button>
              </DialogClose>
              <DialogClose asChild>
                <Button variant="destructive" size="sm" onClick={rotate}>
                  Rotate key
                </Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

const ORIGIN = /^https?:\/\/[^/\s]+$/;

export function OriginsEditor({
  project,
  readOnly = false,
}: {
  project: Project;
  /** members see the list without editing it */
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [origins, setOrigins] = useState(project.allowedOrigins);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const dirty = JSON.stringify(origins) !== JSON.stringify(project.allowedOrigins);

  function add(event: React.FormEvent) {
    event.preventDefault();
    const value = draft.trim().replace(/\/+$/, '');
    if (!ORIGIN.test(value)) {
      toast.error('Use a full origin like https://app.example.com');
      return;
    }
    if (!origins.includes(value)) setOrigins([...origins, value]);
    setDraft('');
  }

  async function save() {
    setPending(true);
    try {
      await clientApi(`/api/projects/${project.id}`, {
        method: 'PATCH',
        body: { allowedOrigins: origins } satisfies UpdateProjectRequest,
      });
      toast.success('Allowed origins saved');
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not save origins'));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="max-w-xl space-y-3">
      {origins.length === 0 ? (
        <p className="flex items-start gap-2 rounded-md bg-ember-soft px-3 py-2 text-xs text-ember-strong dark:text-ember">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {readOnly
            ? 'Events are accepted from any origin.'
            : "Events are accepted from any origin. That's fine for local development, but add your production origins before going live."}
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {origins.map((o) => (
            <li
              key={o}
              className="flex h-9 items-center justify-between pr-1 pl-3 font-mono text-xs"
            >
              {o}
              {!readOnly && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${o}`}
                  onClick={() => setOrigins(origins.filter((x) => x !== o))}
                >
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form onSubmit={add} className="flex gap-2">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="https://app.example.com"
            aria-label="Origin to allow"
            className="h-8 font-mono text-xs"
          />
          <Button type="submit" size="sm" variant="outline">
            <Plus />
            Add
          </Button>
        </form>
      )}
      {dirty && !readOnly && (
        <div className="flex gap-2">
          <Button size="sm" onClick={save} disabled={pending}>
            Save changes
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setOrigins(project.allowedOrigins)}>
            Discard
          </Button>
        </div>
      )}
    </div>
  );
}
