import type { User } from '@clicklore/protocol/api';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { unauthorized } from '../http/errors';
import type { AuthService, Session } from './service';
import { SESSION_COOKIE_MAX_AGE_S, sessionCookieName } from './tokens';

/** Resolves the signed-in user from the session cookie (memoised per request). */
export class Authenticator {
  private readonly resolved = new WeakMap<FastifyRequest, Promise<User | null>>();
  private readonly cookieName: string;

  constructor(
    private readonly auth: Pick<AuthService, 'resolveSession'>,
    private readonly cookieSecure: boolean,
  ) {
    this.cookieName = sessionCookieName(cookieSecure);
  }

  optionalUser(request: FastifyRequest, _reply: FastifyReply): Promise<User | null> {
    let pending = this.resolved.get(request);
    if (!pending) {
      pending = this.resolve(request);
      this.resolved.set(request, pending);
    }
    return pending;
  }

  async requireUser(request: FastifyRequest, reply: FastifyReply): Promise<User> {
    const user = await this.optionalUser(request, reply);
    if (!user) throw unauthorized();
    return user;
  }

  /** Issued once per login; see `SESSION_COOKIE_MAX_AGE_S` for why it is never re-issued. */
  setSessionCookie(reply: FastifyReply, session: Session): void {
    reply.setCookie(this.cookieName, session.token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.cookieSecure,
      path: '/',
      maxAge: SESSION_COOKIE_MAX_AGE_S,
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

  private async resolve(request: FastifyRequest): Promise<User | null> {
    const token = this.sessionToken(request);
    return token ? this.auth.resolveSession(token) : null;
  }
}
