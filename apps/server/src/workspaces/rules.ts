import type { InviteRole, Role } from '@clicklore/protocol/api';
import { conflict, forbidden, HttpError } from '../http/errors';

/**
 * Who may change whom in a workspace. Pure functions over the facts the service reads inside a
 * transaction that locks the workspace row, so two concurrent changes cannot both pass the
 * last-owner check.
 *
 * - members manage nothing (they can only leave);
 * - owners and admins invite, change roles and remove members;
 * - only an owner can make an owner, or change or remove one;
 * - the last owner can be neither demoted nor removed (nor leave).
 */

export const MANAGER_ROLES: readonly Role[] = ['owner', 'admin'];

export function canManage(role: Role): boolean {
  return MANAGER_ROLES.includes(role);
}

export const lastOwner = () =>
  conflict('A workspace needs at least one owner. Make someone else an owner first.', 'last_owner');

export interface MemberChange {
  actor: { userId: string; role: Role };
  target: { userId: string; role: Role };
  /** owners in the workspace right now */
  owners: number;
}

/** Throws unless `actor` may give `target` the role `next`. */
export function assertRoleChange(change: MemberChange, next: Role): void {
  const { actor, target, owners } = change;
  if (!canManage(actor.role)) throw forbidden('Only owners and admins can change roles');
  if (actor.role !== 'owner' && (target.role === 'owner' || next === 'owner')) {
    throw forbidden('Only an owner can make someone an owner or change an owner’s role');
  }
  if (target.role === 'owner' && next !== 'owner' && owners <= 1) throw lastOwner();
}

/** Throws unless `actor` may remove `target` (removing yourself is leaving). */
export function assertRemoval(change: MemberChange): void {
  const { actor, target, owners } = change;
  const leaving = actor.userId === target.userId;
  if (!leaving) {
    if (!canManage(actor.role)) throw forbidden('Only owners and admins can remove members');
    if (actor.role !== 'owner' && target.role === 'owner') {
      throw forbidden('Only an owner can remove an owner');
    }
  }
  if (target.role === 'owner' && owners <= 1) throw lastOwner();
}

/** Throws unless `actor` may create an invite for `role`. */
export function assertCanInvite(actorRole: Role, role: string): asserts role is InviteRole {
  if (!canManage(actorRole)) throw forbidden('Only owners and admins can invite people');
  if (role !== 'admin' && role !== 'member') {
    throw new HttpError(400, 'bad_request', '`role` must be admin or member');
  }
}

export function parseRole(value: unknown): Role {
  if (value === 'owner' || value === 'admin' || value === 'member') return value;
  throw new HttpError(400, 'bad_request', '`role` must be owner, admin or member');
}
