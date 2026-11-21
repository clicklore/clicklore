import type { MeResponse } from '@clicklore/protocol/api';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { tooManyRequests, unauthorized } from '../http/errors';
import { asBody, requiredEmail, requiredSecret, requiredString } from '../http/validate';
import type { Authenticator } from './authenticator';
import { LoginThrottle } from './login-throttle';
import { type AuthService, normalizeEmail } from './service';
import type { SignupState } from './signup';

export interface AuthDeps {
  auth: AuthService;
  authenticator: Authenticator;
  throttle?: LoginThrottle;
}

const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;

export async function authRoutes(app: FastifyInstance, deps: AuthDeps): Promise<void> {
  const { auth, authenticator } = deps;
  const throttle = deps.throttle ?? new LoginThrottle();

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
    const name = requiredString(body, 'name', 1, 100);
    const email = requiredEmail(body, 'email');
    const password = requiredSecret(body, 'password', PASSWORD_MIN, PASSWORD_MAX);
    charge(request, email);
    const user = await auth.signup({ name, email, password });
    authenticator.setSessionCookie(reply, await auth.createSession(user.id));
    const me: MeResponse = await auth.me(user);
    return reply.status(201).send(me);
  });

  app.post('/api/auth/login', async (request, reply) => {
    const body = asBody(request.body);
    const email = requiredEmail(body, 'email');
    const password = requiredSecret(body, 'password', 1, PASSWORD_MAX);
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

  app.get('/api/auth/me', async (request, reply) => {
    const user = await authenticator.requireUser(request, reply);
    const me: MeResponse = await auth.me(user);
    return me;
  });
}
