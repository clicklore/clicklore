import type { FastifyRequest } from 'fastify';
import { tooManyRequests } from '../http/errors';
import { TokenBuckets } from '../lib/token-bucket';

const INVITE_ATTEMPTS = 30;
const INVITE_WINDOW_S = 15 * 60;

/**
 * Invite lookups (preview, accept, signup through an invite) per client IP: 30, refilling over
 * 15 minutes, like the login limits. Tokens are 256-bit, so this is not what keeps them from
 * being guessed; it keeps a client from hammering the lookup.
 */
export function newInviteThrottle(now?: () => number): TokenBuckets {
  return new TokenBuckets(INVITE_ATTEMPTS, INVITE_ATTEMPTS / INVITE_WINDOW_S, now);
}

/** Charges one invite attempt for the client IP; 429 when exhausted. */
export function chargeInviteAttempt(throttle: TokenBuckets, request: FastifyRequest): void {
  if (!throttle.take(request.ip)) {
    throw tooManyRequests('Too many invite attempts, try again in a few minutes');
  }
}
