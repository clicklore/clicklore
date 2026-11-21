import type { SignupMode } from '../config';
import { HttpError } from '../http/errors';

/** Whether self-service signup is open under `mode` (`hasUsers`: any account exists). */
export function signupOpen(mode: SignupMode, hasUsers: boolean): boolean {
  if (mode === 'open') return true;
  if (mode === 'first-user') return !hasUsers;
  return false;
}

export function signupClosed(mode: SignupMode): HttpError {
  return new HttpError(
    403,
    'signup_closed',
    mode === 'first-user'
      ? 'This Clicklore server already has an owner. Ask them for an account.'
      : 'Signup is closed on this Clicklore server. Ask an administrator for an account.',
  );
}

/**
 * `pg_advisory_xact_lock` key ("clsign" in hex) that serialises first-user signups, so two
 * visitors racing on an empty instance cannot both become its owner.
 */
export const SIGNUP_LOCK = 0x636c7369676e;
