import type { Metadata } from 'next';
import { InviteFlow } from '@/components/auth/invite-flow';

export const metadata: Metadata = { title: 'Join a workspace' };

/** `/invite#<token>`: the token is read in the browser, see `InviteFlow`. */
export default function InvitePage() {
  return <InviteFlow />;
}
