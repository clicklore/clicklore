import type { User } from '@clicklore/protocol/api';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { unauthorized } from '../http/errors';
import type { AuthService, Session } from './service';
import { sessionCookieName } from './tokens';

/** Resolves the signed-in user from the session cookie (memoised per request). */
export class Authenticator {
  private readonly resolved = new WeakMap<FastifyRequest, Promise<User | null>>();
  private readonly cookieName: string;

  constructor(
    private readonly auth: AuthService,
    private readonly cookieSecure: boolean,
  ) {
    this.cookieName = sessionCookieName(cookieSecure);
  }

  optionalUser(request: FastifyRequest, reply: FastifyReply): Promise<User | null> {
    let pending = this.resolved.get(request);
    if (!pending) {
      pending = this.resolve(request, reply);
      this.resolved.set(request, pending);
    }
    return pending;
  }

  async requireUser(request: FastifyRequest, reply: FastifyReply): Promise<User> {
    const user = await this.optionalUser(request, reply);
    if (!user) throw unauthorized();
    return user;
  }

  setSessionCookie(reply: FastifyReply, session: Session): void {
    reply.setCookie(this.cookieName, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.cookieSecure,
      path: '/',
      expires: session.expiresAt,
    });
  }

  clearSessionCookie(reply: FastifyReply): void {
    reply.clearCookie(this.cookieName, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.cookieSecure,
    });
  }

  sessionToken(request: FastifyRequest): string | undefined {
    const token = request.cookies[this.cookieName];
    return token && token.length <= 128 ? token : undefined;
  }

  private async resolve(request: FastifyRequest, reply: FastifyReply): Promise<User | null> {
    const token = this.sessionToken(request);
    if (!token) return null;
    const session = await this.auth.resolveSession(token);
    if (!session) return null;
    if (session.renewed) this.setSessionCookie(reply, session.renewed);
    return session.user;
  }
}
