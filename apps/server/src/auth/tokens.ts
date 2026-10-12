import { createHash, randomBytes } from 'node:crypto';

/**
 * Session cookie name. With Secure cookies the `__Host-` prefix makes browsers reject the cookie
 * unless it is host-only, Secure and Path=/, so a sibling subdomain cannot set or shadow it.
 */
export function sessionCookieName(secure: boolean): string {
  return secure ? '__Host-cl_session' : 'cl_session';
}
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Sliding expiry is refreshed at most this often to avoid a write per request. */
export const SESSION_REFRESH_MS = 24 * 60 * 60 * 1000;

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Public ingest key: `cl_` + 24 base62 chars (~143 bits), unbiased via rejection sampling. */
export function newProjectKey(): string {
  let out = 'cl_';
  while (out.length < 27) {
    for (const byte of randomBytes(32)) {
      if (byte >= 248) continue; // 248 = 62 * 4, keeps the distribution uniform
      out += BASE62[byte % 62];
      if (out.length === 27) break;
    }
  }
  return out;
}
