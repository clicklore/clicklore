import { badRequest } from './errors';

/**
 * Tiny request-body validators. Bodies are small and few, so explicit checks with clear messages
 * beat pulling in a schema library.
 */

export type Body = Record<string, unknown>;

export function asBody(value: unknown): Body {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw badRequest('Request body must be a JSON object');
  }
  return value as Body;
}

export function requiredString(body: Body, key: string, min: number, max: number): string {
  const value = body[key];
  if (typeof value !== 'string') throw badRequest(`\`${key}\` is required`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw badRequest(`\`${key}\` must be ${min}-${max} characters`);
  }
  return trimmed;
}

export function optionalString(
  body: Body,
  key: string,
  min: number,
  max: number,
): string | undefined {
  if (body[key] === undefined) return undefined;
  return requiredString(body, key, min, max);
}

/** Like `requiredString` but without trimming (passwords). */
export function requiredSecret(body: Body, key: string, min: number, max: number): string {
  const value = body[key];
  if (typeof value !== 'string') throw badRequest(`\`${key}\` is required`);
  if (value.length < min || value.length > max) {
    throw badRequest(`\`${key}\` must be ${min}-${max} characters`);
  }
  return value;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function requiredEmail(body: Body, key: string): string {
  const value = requiredString(body, key, 3, 254);
  if (!EMAIL.test(value)) throw badRequest(`\`${key}\` must be an email address`);
  return value;
}

export function positiveInt(value: unknown, name: string, max = 2_147_483_647): number {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(n) || n < 1 || n > max) {
    throw badRequest(`\`${name}\` must be a positive integer`);
  }
  return n;
}
