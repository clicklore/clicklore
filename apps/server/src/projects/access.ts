import type { Role, User } from '@clicklore/protocol/api';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Authenticator } from '../auth/authenticator';
import { forbidden, notFound } from '../http/errors';
import { positiveInt } from '../http/validate';
import { hasRole, type ProjectAccess, type ProjectService } from './service';

/** The caller's access to the project in the route's `:id`. */
export interface RequestProjectAccess extends ProjectAccess {
  user: User;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the project scope's gate before any `/api/projects/:id/...` handler runs. */
    projectAccess: RequestProjectAccess | null;
  }
  interface FastifyContextConfig {
    /** Minimum role for a `/api/projects/:id/...` route; `member` when unset. */
    minRole?: Role;
  }
}

/** Re-reads a session token (the live stream re-checks long-lived connections with it). */
export interface SessionResolver {
  resolveSession(token: string): Promise<{ id: string } | null>;
}

/** Matches every route under `/api/projects/:id`. */
const PROJECT_ROUTE = /^\/api\/projects\/:id(?:\/|$)/;
/** Instance decorator that marks the project scope (inherited by plugins registered inside it). */
const SCOPE_MARK = 'projectGate';

/**
 * The tenant gate for `/api/projects/:id/...`: signed-in user, member of the project's workspace
 * (404 otherwise, so ids of other tenants' projects are not confirmed), and minimum role.
 */
export class ProjectGate {
  constructor(
    private readonly authenticator: Authenticator,
    private readonly projects: ProjectService,
    private readonly sessions: SessionResolver,
  ) {}

  async check(
    request: FastifyRequest,
    reply: FastifyReply,
    minimum: Role = 'member',
  ): Promise<RequestProjectAccess> {
    const user = await this.authenticator.requireUser(request, reply);
    const params = request.params as { id?: unknown };
    const projectId = positiveInt(params.id, 'id');
    const access = await this.projects.access(user.id, projectId);
    if (!access) throw notFound('Project not found');
    if (!hasRole(access.role, minimum)) throw forbidden(`Requires the ${minimum} role`);
    return { ...access, user };
  }

  /**
   * For long-lived requests (the live stream), checked again from time to time: the request's
   * session is still valid for the same user, and that user is still a member of the project.
   */
  async stillAllowed(request: FastifyRequest, access: RequestProjectAccess): Promise<boolean> {
    const token = this.authenticator.sessionToken(request);
    const user = token ? await this.sessions.resolveSession(token) : null;
    if (!user || user.id !== access.user.id) return false;
    return (await this.projects.access(user.id, access.project.id)) !== null;
  }
}

/**
 * Makes `scope` the project scope: a preHandler runs the gate (with the route's
 * `config.minRole`) before every handler and stores the result on `request.projectAccess`.
 * Register every `/api/projects/:id/...` route inside it; `requireProjectScope` enforces that.
 */
export function useProjectGate(scope: FastifyInstance, gate: Pick<ProjectGate, 'check'>): void {
  scope.decorate(SCOPE_MARK, gate);
  scope.decorateRequest('projectAccess', null);
  scope.addHook('preHandler', async (request, reply) => {
    request.projectAccess = await gate.check(request, reply, request.routeOptions.config.minRole);
  });
}

/**
 * Fails app startup when a `/api/projects/:id/...` route is registered outside the project scope
 * (and so would skip the tenant gate). Add it on the root instance before any route.
 */
export function requireProjectScope(app: FastifyInstance): void {
  app.addHook('onRoute', function (route) {
    if (PROJECT_ROUTE.test(route.url) && !this.hasDecorator(SCOPE_MARK)) {
      throw new Error(
        `${String(route.method)} ${route.url} must be registered inside the project scope (useProjectGate)`,
      );
    }
  });
}

/** The gate's result inside the project scope. */
export function accessOf(request: FastifyRequest): RequestProjectAccess {
  const access = request.projectAccess;
  if (!access) throw new Error(`${request.routeOptions.url} is not inside the project scope`);
  return access;
}
