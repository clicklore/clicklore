import type { Role } from '@clicklore/protocol/api';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Authenticator } from '../auth/authenticator';
import { forbidden, notFound } from '../http/errors';
import { positiveInt } from '../http/validate';
import { hasRole, type ProjectAccess, type ProjectService } from './service';

export type RequireProjectAccess = (
  request: FastifyRequest,
  reply: FastifyReply,
  minimum?: Role,
) => Promise<ProjectAccess>;

/**
 * The single gate for every `/api/projects/:id/...` route: signed-in user, member of the project's
 * workspace (404 otherwise, so ids of other tenants' projects are not confirmed), and minimum role.
 */
export function projectAccessGuard(
  authenticator: Authenticator,
  projectsService: ProjectService,
): RequireProjectAccess {
  return async (request, reply, minimum = 'member') => {
    const user = await authenticator.requireUser(request, reply);
    const params = request.params as { id?: unknown };
    const projectId = positiveInt(params.id, 'id');
    const access = await projectsService.access(user.id, projectId);
    if (!access) throw notFound('Project not found');
    if (!hasRole(access.role, minimum)) throw forbidden(`Requires the ${minimum} role`);
    return access;
  };
}
