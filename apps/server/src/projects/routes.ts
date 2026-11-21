import type { Project, ProjectsResponse, ProjectWithStatus } from '@clicklore/protocol/api';
import type { FastifyInstance } from 'fastify';
import type { Authenticator } from '../auth/authenticator';
import type { ClickHouseClient } from '../clickhouse/client';
import { badRequest, conflict, forbidden } from '../http/errors';
import { asBody, optionalString, requiredString } from '../http/validate';
import { isValidOriginEntry } from '../ingest/origins';
import type { ProjectKeyCache } from '../ingest/project-keys';
import { accessOf } from './access';
import type { ProjectService } from './service';
import { withStatus } from './status';

export interface ProjectDeps {
  ch: ClickHouseClient;
  authenticator: Authenticator;
  projects: ProjectService;
  keys: ProjectKeyCache;
  /** each project brings its own AI allowance, so their number is capped */
  maxProjectsPerWorkspace: number;
}

const MAX_ORIGINS = 50;

/** `GET /api/projects` and `POST /api/projects`: not tied to one project, so outside the scope. */
export async function projectRoutes(app: FastifyInstance, deps: ProjectDeps): Promise<void> {
  const { ch, authenticator, projects } = deps;

  app.get('/api/projects', async (request, reply) => {
    const user = await authenticator.requireUser(request, reply);
    const response: ProjectsResponse = {
      projects: await withStatus(ch, await projects.listForUser(user.id)),
    };
    return response;
  });

  app.post('/api/projects', async (request, reply) => {
    const user = await authenticator.requireUser(request, reply);
    const body = asBody(request.body);
    const name = requiredString(body, 'name', 1, 100);
    const workspaceId = optionalString(body, 'workspaceId', 1, 64);
    const allowed = await projects.manageableWorkspaces(user.id);
    const target = workspaceId ? allowed.find((w) => w.id === workspaceId) : allowed[0];
    if (!target) {
      throw forbidden('You need to be an owner or admin of the workspace to create projects');
    }
    const created = await projects.create(
      target.id,
      name,
      deps.maxProjectsPerWorkspace,
      target.role,
    );
    if (!created) {
      throw conflict(
        `This workspace already has ${deps.maxProjectsPerWorkspace} projects, the most this server allows (MAX_PROJECTS_PER_WORKSPACE).`,
        'project_limit_reached',
      );
    }
    return reply.status(201).send(await withOneStatus(ch, created));
  });
}

/** `/api/projects/:id` itself; registered inside the project scope. */
export async function projectItemRoutes(app: FastifyInstance, deps: ProjectDeps): Promise<void> {
  const { ch, projects, keys } = deps;

  app.get('/api/projects/:id', async (request) => withOneStatus(ch, accessOf(request).project));

  app.patch('/api/projects/:id', { config: { minRole: 'admin' } }, async (request) => {
    const { project, role } = accessOf(request);
    const body = asBody(request.body);
    const name = optionalString(body, 'name', 1, 100);
    const allowedOrigins =
      body.allowedOrigins === undefined ? undefined : parseOrigins(body.allowedOrigins);
    if (name === undefined && allowedOrigins === undefined) return withOneStatus(ch, project); // nothing to change
    const updated = await projects.update(
      project.id,
      {
        ...(name !== undefined && { name }),
        ...(allowedOrigins !== undefined && { allowedOrigins }),
      },
      role,
    );
    keys.invalidateProject(project.id);
    return withOneStatus(ch, updated);
  });

  app.post('/api/projects/:id/rotate-key', { config: { minRole: 'admin' } }, async (request) => {
    const { project, role } = accessOf(request);
    const updated = await projects.rotateKey(project.id, role);
    keys.invalidateProject(project.id);
    return withOneStatus(ch, updated);
  });
}

async function withOneStatus(ch: ClickHouseClient, project: Project): Promise<ProjectWithStatus> {
  return (await withStatus(ch, [project]))[0]!;
}

function parseOrigins(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > MAX_ORIGINS) {
    throw badRequest(`\`allowedOrigins\` must be an array of at most ${MAX_ORIGINS} origins`);
  }
  const out = new Set<string>();
  for (const item of value) {
    const entry = typeof item === 'string' ? item.trim().replace(/\/$/, '') : '';
    if (!isValidOriginEntry(entry)) {
      throw badRequest(`Invalid origin "${String(item)}" (expected e.g. https://app.example.com)`);
    }
    out.add(entry);
  }
  return [...out];
}
