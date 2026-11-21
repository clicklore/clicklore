import 'server-only';
import { apiFetchOptional } from './api';

/** `GET /api/auth/signup` (mirrors `SignupState` in apps/server/src/auth/signup.ts). */
export interface SignupState {
  mode: 'first-user' | 'open' | 'closed';
  /** a visitor may create an account now */
  open: boolean;
  /** no account exists yet: the next signup becomes the server's first owner */
  bootstrap: boolean;
}

/** Whether signup is open; null when the API can't say (the form is shown, the API decides). */
export function getSignupState(): Promise<SignupState | null> {
  return apiFetchOptional<SignupState>('/api/auth/signup');
}
