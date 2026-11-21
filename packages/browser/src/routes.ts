/**
 * Heuristic route templates: `/projects/8f2c…/settings` -> `/projects/:id/settings`.
 * Framework adapters replace this with the router's real template via `setRoute()`.
 */

import { isUuid } from './ids';

const NUMERIC = /^\d+$/;
const HEX = /^[0-9a-f]{12,}$/i;
/** nanoid / cuid / base62 ids: long, mixes digits and letters, no word separators. */
const OPAQUE = /^(?=.*\d)(?=.*[a-z])[a-z0-9_-]{16,}$/i;
const JWT = /^ey[\w-]{6,}(?:\.[\w-]*){2,4}$/;
const EMAIL = /[^/@]+@[^/@]+/;
/** Prefixed ids such as `cl_x8f2k`, `prj_123`, `usr-9a8b7c`. */
const PREFIXED = /^[a-z]{2,6}[_-](?=.*\d)[a-z0-9]{4,}$/i;

export function isIdSegment(segment: string): boolean {
  return (
    NUMERIC.test(segment) ||
    isUuid(segment) ||
    HEX.test(segment) ||
    OPAQUE.test(segment) ||
    PREFIXED.test(segment) ||
    JWT.test(segment) ||
    EMAIL.test(segment)
  );
}

export function routeTemplate(pathname: string): string {
  if (pathname === '' || pathname === '/') return '/';
  let out = '';
  for (const raw of pathname.split('/')) {
    if (!raw) continue;
    let segment = raw;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      // keep the raw segment when it is not valid percent-encoding
    }
    out += `/${isIdSegment(segment) ? ':id' : segment}`;
  }
  return out || '/';
}
