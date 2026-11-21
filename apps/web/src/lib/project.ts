import 'server-only';
import type {
  MeResponse,
  ProjectsResponse,
  ProjectWithStatus,
  Workspace,
} from '@clicklore/protocol/api';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { apiFetch } from './api';

/** The signed-in user, fetched once per request however many layouts and pages ask. */
export const getMe = cache(() => apiFetch<MeResponse>('/api/auth/me'));

/** The user's projects (with ingest status), fetched once per request. */
export const getProjects = cache(async () => {
  const { projects } = await apiFetch<ProjectsResponse>('/api/projects');
  return projects;
});

export interface ProjectContext {
  projectId: number;
  project: ProjectWithStatus;
  /** the project's workspace, with the caller's role in it */
  workspace: Workspace;
  /** "/p/<id>", the root of the project's pages */
  base: string;
}

const projectContext = cache(async (raw: string): Promise<ProjectContext> => {
  const projectId = Number(raw);
  if (!Number.isSafeInteger(projectId) || projectId <= 0) notFound();
  const [projects, me] = await Promise.all([getProjects(), getMe()]);
  const project = projects.find((p) => p.id === projectId);
  if (!project) notFound();
  const workspace = me.workspaces.find((w) => w.id === project.workspaceId) ?? {
    id: project.workspaceId,
    name: 'Workspace',
    role: project.role,
  };
  return { projectId, project, workspace, base: `/p/${projectId}` };
});

/**
 * Validates `[projectId]` and resolves the project from the (cached) project list, so the layout
 * and the page share one `/api/projects` call. Renders not-found for unknown or foreign projects.
 */
export async function getProjectContext(
  params: Promise<{ projectId: string }>,
): Promise<ProjectContext> {
  const { projectId } = await params;
  return projectContext(projectId);
}
