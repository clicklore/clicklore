import { randomBytes } from 'node:crypto';
import type { Db } from '../db/client';
import { type Body, requiredEmail, requiredSecret, requiredString } from '../http/validate';

/**
 * Account input rules shared by the HTTP routes and the admin CLI, so an account created or reset
 * by an operator passes exactly the checks a signup does.
 */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;
export const NAME_MAX = 100;

/** `db` or the transaction handed to `db.transaction(...)`. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function nameInput(body: Body, key = 'name'): string {
  return requiredString(body, key, 1, NAME_MAX);
}

export function emailInput(body: Body, key = 'email'): string {
  return normalizeEmail(requiredEmail(body, key));
}

/** A new password (length rules; not trimmed). */
export function newPasswordInput(body: Body, key = 'password'): string {
  return requiredSecret(body, key, PASSWORD_MIN, PASSWORD_MAX);
}

/** A password to verify: any length up to the maximum, so old short passwords still work. */
export function currentPasswordInput(body: Body, key = 'password'): string {
  return requiredSecret(body, key, 1, PASSWORD_MAX);
}

/** A random password for the admin CLI: 24 base64url characters (144 bits). */
export function generatePassword(): string {
  return randomBytes(18).toString('base64url');
}
