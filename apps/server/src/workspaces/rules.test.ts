import type { Role } from '@clicklore/protocol/api';
import { describe, expect, it } from 'vitest';
import type { HttpError } from '../http/errors';
import { assertCanInvite, assertRemoval, assertRoleChange, type MemberChange } from './rules';

const change = (actor: Role, target: Role, owners: number, self = false): MemberChange => ({
  actor: { userId: 'a', role: actor },
  target: { userId: self ? 'a' : 't', role: target },
  owners,
});

function code(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (error) {
    return (error as HttpError).code;
  }
}

describe('role changes', () => {
  it('lets owners and admins manage members and admins', () => {
    for (const actor of ['owner', 'admin'] as const) {
      expect(code(() => assertRoleChange(change(actor, 'member', 1), 'admin'))).toBeNull();
      expect(code(() => assertRoleChange(change(actor, 'admin', 1), 'member'))).toBeNull();
    }
  });

  it('refuses members, even on themselves', () => {
    expect(code(() => assertRoleChange(change('member', 'member', 1), 'admin'))).toBe('forbidden');
    expect(code(() => assertRoleChange(change('member', 'member', 1, true), 'admin'))).toBe(
      'forbidden',
    );
  });

  it('keeps owners in the hands of owners', () => {
    expect(code(() => assertRoleChange(change('admin', 'member', 1), 'owner'))).toBe('forbidden');
    expect(code(() => assertRoleChange(change('admin', 'admin', 1, true), 'owner'))).toBe(
      'forbidden',
    );
    expect(code(() => assertRoleChange(change('admin', 'owner', 2), 'admin'))).toBe('forbidden');
    expect(code(() => assertRoleChange(change('owner', 'member', 1), 'owner'))).toBeNull();
    expect(code(() => assertRoleChange(change('owner', 'owner', 2), 'admin'))).toBeNull();
  });

  it('never demotes the last owner', () => {
    expect(code(() => assertRoleChange(change('owner', 'owner', 1, true), 'admin'))).toBe(
      'last_owner',
    );
    expect(code(() => assertRoleChange(change('owner', 'owner', 2, true), 'admin'))).toBeNull();
    // a no-op on the last owner is fine
    expect(code(() => assertRoleChange(change('owner', 'owner', 1, true), 'owner'))).toBeNull();
  });
});

describe('removals', () => {
  it('lets owners and admins remove members and admins', () => {
    expect(code(() => assertRemoval(change('admin', 'member', 1)))).toBeNull();
    expect(code(() => assertRemoval(change('admin', 'admin', 1)))).toBeNull();
    expect(code(() => assertRemoval(change('owner', 'admin', 1)))).toBeNull();
  });

  it('refuses members removing others', () => {
    expect(code(() => assertRemoval(change('member', 'member', 1)))).toBe('forbidden');
  });

  it('lets only owners remove owners, never the last one', () => {
    expect(code(() => assertRemoval(change('admin', 'owner', 2)))).toBe('forbidden');
    expect(code(() => assertRemoval(change('owner', 'owner', 2)))).toBeNull();
  });

  it('lets anyone leave except the last owner', () => {
    expect(code(() => assertRemoval(change('member', 'member', 1, true)))).toBeNull();
    expect(code(() => assertRemoval(change('admin', 'admin', 1, true)))).toBeNull();
    expect(code(() => assertRemoval(change('owner', 'owner', 2, true)))).toBeNull();
    expect(code(() => assertRemoval(change('owner', 'owner', 1, true)))).toBe('last_owner');
  });
});

describe('invites', () => {
  it('lets owners and admins invite admins and members, never owners', () => {
    expect(code(() => assertCanInvite('owner', 'admin'))).toBeNull();
    expect(code(() => assertCanInvite('admin', 'admin'))).toBeNull();
    expect(code(() => assertCanInvite('admin', 'member'))).toBeNull();
    expect(code(() => assertCanInvite('owner', 'owner'))).toBe('bad_request');
    expect(code(() => assertCanInvite('member', 'member'))).toBe('forbidden');
  });
});
