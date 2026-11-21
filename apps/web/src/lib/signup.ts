import 'server-only';
import type { SignupState } from '@clicklore/protocol/api';
import { apiFetchOptional } from './api';

/** Whether signup is open; null when the API can't say (the form is shown, the API decides). */
export function getSignupState(): Promise<SignupState | null> {
  return apiFetchOptional<SignupState>('/api/auth/signup');
}
