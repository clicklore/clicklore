import type { Project, ProjectsResponse, ProjectWithStatus } from '@clicklore/protocol/api';
import type { FastifyInstance } from 'fastify';
import type { Authenticator } from '../auth/authenticator';
import type { ClickHouseClient } from '../clickhouse/client';
import { badRequest, forbidden } from '../http/errors';
import { asBody, optionalString, requiredString } from '../http/validate';
import { isValidOriginEntry } from '../ingest/origins';
import type { ProjectKeyCache } from '../ingest/project-keys';
import type { RequireProjectAccess } from './access';
import type { ProjectService } from './service';
import { withStatus } from './status';

export interface ProjectDeps {
  ch: ClickHouseClient;
  authenticator: Authenticator;
  projects: ProjectService;
  requireProjectAccess: RequireProjectAccess;
  keys: ProjectKeyCache;
}

const MAX_ORIGINS = 50;

export async function projectRoutes(app: FastifyInstance, deps: ProjectDeps): Promise<void> {
  const { ch, authenticator, projects, requireProjectAccess, keys } = deps;

  const one = async (project: Project): Promise<ProjectWithStatus> =>
    (await withStatus(ch, [project]))[0]!;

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
    const allowed = await projects.manageableWorkspaceIds(user.id);
    const target = workspaceId ?? allowed[0];
    if (!target || !allowed.includes(target)) {
      throw forbidden('You need to be an owner or admin of the workspace to create projects');
    }
    return reply.status(201).send(await one(await projects.create(target, name)));
  });

  app.get('/api/projects/:id', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply);
    return one(project);
  });

  app.patch('/api/projects/:id', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply, 'admin');
    const body = asBody(request.body);
    const name = optionalString(body, 'name', 1, 100);
    const allowedOrigins =
      body.allowedOrigins === undefined ? undefined : parseOrigins(body.allowedOrigins);
    if (name === undefined && allowedOrigins === undefined) return one(project); // nothing to change
    const updated = await projects.update(project.id, {
      ...(name !== undefined && { name }),
      ...(allowedOrigins !== undefined && { allowedOrigins }),
    });
    keys.invalidateProject(project.id);
    return one(updated);
  });

  app.post('/api/projects/:id/rotate-key', async (request, reply) => {
    const { project } = await requireProjectAccess(request, reply, 'admin');
    const updated = await projects.rotateKey(project.id);
    keys.invalidateProject(project.id);
    return one(updated);
  });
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
