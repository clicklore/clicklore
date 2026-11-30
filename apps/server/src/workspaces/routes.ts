import type {
  AcceptInviteResponse,
  CreatedInvite,
  InvitePreview,
  InvitesResponse,
  MembersResponse,
  Workspace,
} from '@clicklore/protocol/api';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { emailInput, nameInput } from '../auth/accounts';
import type { Authenticator } from '../auth/authenticator';
import { badRequest, forbidden, notFound } from '../http/errors';
import { asBody } from '../http/validate';
import type { TokenBuckets } from '../lib/token-bucket';
import { isUuid } from '../lib/uuid';
import { chargeInviteAttempt } from './invite-throttle';
import { type InviteService, inviteUrl, parseInviteToken } from './invites';
import { assertCanInvite, canManage, parseRole } from './rules';
import type { WorkspaceService } from './service';

export interface WorkspaceDeps {
  authenticator: Authenticator;
  workspaces: WorkspaceService;
  invites: InviteService;
  /** dashboard origin, for invite links */
  webOrigin: string;
  /** per-IP limit on invite previews and accepts */
  inviteThrottle: TokenBuckets;
}

/**
 * `/api/workspaces/:workspaceId/...` (members, invites) and `/api/invites/...` (the invite page).
 * Workspace routes check membership themselves (404 for non-members, like projects); they are not
 * project routes, so they live outside the project scope.
 */
export async function workspaceRoutes(app: FastifyInstance, deps: WorkspaceDeps): Promise<void> {
  const { authenticator, workspaces, invites } = deps;

  /** The caller and their workspace (404 unless they are a member; 403 below `manage`). */
  const access = async (request: FastifyRequest, reply: FastifyReply, manage = false) => {
    const user = await authenticator.requireUser(request, reply);
    const { workspaceId } = request.params as { workspaceId?: unknown };
    const workspace = isUuid(workspaceId) ? await workspaces.forMember(user.id, workspaceId) : null;
    if (!workspace) throw notFound('Workspace not found');
    if (manage && !canManage(workspace.role)) {
      throw forbidden('Only owners and admins can do this');
    }
    return { user, workspace };
  };

  app.get('/api/workspaces/:workspaceId/members', async (request, reply) => {
    const { workspace } = await access(request, reply);
    const response: MembersResponse = {
      workspace,
      members: await workspaces.members(workspace.id),
    };
    return response;
  });

  app.patch('/api/workspaces/:workspaceId', async (request, reply) => {
    const { workspace } = await access(request, reply, true);
    const name = nameInput(asBody(request.body));
    await workspaces.rename(workspace.id, name);
    const response: Workspace = { ...workspace, name };
    return response;
  });

  app.patch('/api/workspaces/:workspaceId/members/:userId', async (request, reply) => {
    const { user, workspace } = await access(request, reply);
    const role = parseRole(asBody(request.body).role);
    await workspaces.changeRole(user.id, workspace.id, userIdParam(request), role);
    return reply.status(204).send();
  });

  // Removing yourself is leaving (any role, except the last owner).
  app.delete('/api/workspaces/:workspaceId/members/:userId', async (request, reply) => {
    const { user, workspace } = await access(request, reply);
    await workspaces.removeMember(user.id, workspace.id, userIdParam(request));
    return reply.status(204).send();
  });

  app.get('/api/workspaces/:workspaceId/invites', async (request, reply) => {
    const { workspace } = await access(request, reply, true);
    const response: InvitesResponse = { invites: await invites.list(workspace.id) };
    return response;
  });

  app.post('/api/workspaces/:workspaceId/invites', async (request, reply) => {
    const { user, workspace } = await access(request, reply);
    const body = asBody(request.body);
    const role: string =
      body.role === undefined ? 'member' : typeof body.role === 'string' ? body.role : '';
    // refuses early; `invites.create` checks the role again in the transaction that inserts
    assertCanInvite(workspace.role, role);
    const email = body.email === undefined || body.email === '' ? undefined : emailInput(body);
    const days = body.expiresInDays;
    if (days !== undefined && typeof days !== 'number') {
      throw badRequest('`expiresInDays` must be a number');
    }
    const created = await invites.create({
      workspaceId: workspace.id,
      role,
      email,
      days,
      createdBy: user.id,
    });
    const response: CreatedInvite = {
      invite: created.invite,
      url: inviteUrl(deps.webOrigin, created.token),
    };
    return reply.header('cache-control', 'no-store').status(201).send(response);
  });

  app.delete('/api/workspaces/:workspaceId/invites/:inviteId', async (request, reply) => {
    const { workspace } = await access(request, reply, true);
    const { inviteId } = request.params as { inviteId?: unknown };
    if (!isUuid(inviteId) || !(await invites.revoke(workspace.id, inviteId))) {
      throw notFound('Invite not found');
    }
    return reply.status(204).send();
  });

  // Public: the invite page shows what the link is for before anyone signs in or up.
  app.post('/api/invites/preview', async (request, reply) => {
    chargeInviteAttempt(deps.inviteThrottle, request);
    const token = parseInviteToken(asBody(request.body).token);
    const user = await authenticator.optionalUser(request, reply);
    const response: InvitePreview = await invites.preview(token, user);
    return reply.header('cache-control', 'no-store').send(response);
  });

  app.post('/api/invites/accept', async (request, reply) => {
    const user = await authenticator.requireUser(request, reply);
    chargeInviteAttempt(deps.inviteThrottle, request);
    const token = parseInviteToken(asBody(request.body).token);
    const joined = await invites.accept(token, user);
    const response: AcceptInviteResponse = {
      workspace: { id: joined.workspaceId, name: joined.name, role: joined.role },
    };
    return response;
  });
}

function userIdParam(request: FastifyRequest): string {
  const { userId } = request.params as { userId?: unknown };
  if (!isUuid(userId)) throw notFound('Member not found');
  return userId;
}
