import type { User } from '@clicklore/protocol/api';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { Authenticator } from './authenticator';
import { SESSION_COOKIE_MAX_AGE_S } from './tokens';

const user: User = { id: 'u1', email: 'ada@example.com', name: 'Ada' };

function fakeReply() {
  const setCookie = vi.fn();
  return { setCookie, reply: { setCookie } as unknown as FastifyReply };
}

function fakeRequest(cookies: Record<string, string>): FastifyRequest {
  return { cookies } as unknown as FastifyRequest;
}

describe('Authenticator', () => {
  it('issues a long-lived session cookie at login', () => {
    const authenticator = new Authenticator({ resolveSession: vi.fn() }, true);
    const { setCookie, reply } = fakeReply();
    authenticator.setSessionCookie(reply, { token: 'tok', expiresAt: new Date() });
    expect(setCookie).toHaveBeenCalledWith('__Host-cl_session', 'tok', {
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
      path: '/',
      maxAge: SESSION_COOKIE_MAX_AGE_S,
    });
    expect(SESSION_COOKIE_MAX_AGE_S).toBe(400 * 24 * 60 * 60);
  });

  it('never re-issues the cookie when resolving a session (renewal is server-side)', async () => {
    const resolveSession = vi.fn(async (token: string) => (token === 'tok' ? user : null));
    const authenticator = new Authenticator({ resolveSession }, false);
    const { setCookie, reply } = fakeReply();
    const request = fakeRequest({ cl_session: 'tok' });

    expect(await authenticator.requireUser(request, reply)).toEqual(user);
    expect(await authenticator.optionalUser(request, reply)).toEqual(user);
    expect(resolveSession).toHaveBeenCalledTimes(1);
    expect(setCookie).not.toHaveBeenCalled();
  });

  it('rejects requests without a valid session', async () => {
    const authenticator = new Authenticator({ resolveSession: async () => null }, false);
    const { reply } = fakeReply();
    expect(await authenticator.optionalUser(fakeRequest({}), reply)).toBeNull();
    await expect(
      authenticator.requireUser(fakeRequest({ cl_session: 'expired' }), reply),
    ).rejects.toMatchObject({ status: 401 });
  });
});
