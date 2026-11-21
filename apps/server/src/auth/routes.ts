import type { MeResponse, SignupState } from '@clicklore/protocol/api';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { tooManyRequests, unauthorized } from '../http/errors';
import { asBody } from '../http/validate';
import type { TokenBuckets } from '../lib/token-bucket';
import { chargeInviteAttempt, newInviteThrottle } from '../workspaces/invite-throttle';
import { parseInviteToken } from '../workspaces/invites';
import {
  currentPasswordInput,
  emailInput,
  nameInput,
  newPasswordInput,
  normalizeEmail,
} from './accounts';
import type { Authenticator } from './authenticator';
import { LoginThrottle } from './login-throttle';
import type { AuthService } from './service';

export interface AuthDeps {
  auth: AuthService;
  authenticator: Authenticator;
  throttle?: LoginThrottle;
  /** shared with the invite routes: signing up through an invite is an invite attempt too */
  inviteThrottle?: TokenBuckets;
}

export async function authRoutes(app: FastifyInstance, deps: AuthDeps): Promise<void> {
  const { auth, authenticator } = deps;
  const throttle = deps.throttle ?? new LoginThrottle();
  const inviteThrottle = deps.inviteThrottle ?? newInviteThrottle();

  const charge = (request: FastifyRequest, email: string) => {
    if (!throttle.attempt(normalizeEmail(email), request.ip)) {
      throw tooManyRequests('Too many attempts, try again in a few minutes');
    }
  };

  // Public: the dashboard's signup and login pages read it to hide or explain signup.
  app.get('/api/auth/signup', async (_request, reply) => {
    const state: SignupState = await auth.signupState();
    return reply.header('cache-control', 'no-store').send(state);
  });

  app.post('/api/auth/signup', async (request, reply) => {
    const body = asBody(request.body);
    const name = nameInput(body);
    const email = emailInput(body);
    const password = newPasswordInput(body);
    const invite = body.invite === undefined ? undefined : parseInviteToken(body.invite);
    charge(request, email);
    if (invite !== undefined) chargeInviteAttempt(inviteThrottle, request);
    const user = await auth.signup({ name, email, password, invite });
    authenticator.setSessionCookie(reply, await auth.createSession(user.id));
    const me: MeResponse = await auth.me(user);
    return reply.status(201).send(me);
  });

  app.post('/api/auth/login', async (request, reply) => {
    const body = asBody(request.body);
    const email = emailInput(body);
    const password = currentPasswordInput(body);
    charge(request, email);
    const user = await auth.verifyCredentials(email, password);
    if (!user) throw unauthorized('Invalid email or password');
    throttle.succeeded(normalizeEmail(email), request.ip);
    authenticator.setSessionCookie(reply, await auth.createSession(user.id));
    const me: MeResponse = await auth.me(user);
    return me;
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = authenticator.sessionToken(request);
    if (token) await auth.deleteSession(token);
    authenticator.clearSessionCookie(reply);
    return reply.status(204).send();
  });

  // Change your own password: the current one is required (and throttled like a login), every
  // other session of the account is signed out.
  app.post('/api/auth/password', async (request, reply) => {
    const user = await authenticator.requireUser(request, reply);
    const body = asBody(request.body);
    const current = currentPasswordInput(body, 'currentPassword');
    const next = newPasswordInput(body, 'newPassword');
    charge(request, user.email);
    await auth.changePassword(user.id, current, next, authenticator.sessionToken(request));
    throttle.succeeded(normalizeEmail(user.email), request.ip);
    return reply.status(204).send();
  });

  app.get('/api/auth/me', async (request, reply) => {
    const user = await authenticator.requireUser(request, reply);
    const me: MeResponse = await auth.me(user);
    return me;
  });
}
