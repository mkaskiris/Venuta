import { createAccessControl } from 'better-auth/plugins/access'
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access'

export const ac = createAccessControl(defaultStatements)

/**
 * A Member's role in an Org, as the organization plugin checks it: owner (the
 * creator; everything), admin (manages the Org and its Members but can't
 * delete the Org) and staff (no Org management). Shared by the server plugin
 * (#/auth/auth.server) and its client (#/auth/auth-client).
 */
export const memberRoles = {
  owner: ac.newRole(ownerAc.statements),
  admin: ac.newRole(adminAc.statements),
  staff: ac.newRole(memberAc.statements),
}

/** The roles an invitation may give. Only an Org's creator is its owner. */
export const invitableRoles = ['admin', 'staff'] as const

export type InvitableRole = (typeof invitableRoles)[number]

export function isInvitableRole(role: string): role is InvitableRole {
  return (invitableRoles as readonly string[]).includes(role)
}

export type MemberRole = keyof typeof memberRoles

export function isMemberRole(role: string): role is MemberRole {
  return Object.hasOwn(memberRoles, role)
}

type Permissions = Parameters<(typeof memberRoles)['owner']['authorize']>[0]

/** Whether a Member with `role` holds `permissions`, as the organization plugin checks them. */
function hasPermission(role: string, permissions: Permissions) {
  if (!Object.hasOwn(memberRoles, role)) return false
  return memberRoles[role as keyof typeof memberRoles].authorize(permissions).success
}

/** Whether a Member with `role` may edit the Org's name and logo. */
export function canEditOrg(role: string) {
  return hasPermission(role, { organization: ['update'] })
}

/** Whether a Member with `role` may change the Org's support email and terms URL. Every Member sees them. */
export function canEditOrgContact(role: string) {
  return role === 'owner'
}

/** Whether a Member with `role` may invite Members and see and revoke pending invitations. */
export function canInvite(role: string) {
  return hasPermission(role, { invitation: ['create', 'cancel'] })
}

/** Whether a Member with `role` may see the Org's Members, change their roles and remove them. */
export function canManageMembers(role: string) {
  return hasPermission(role, { member: ['update', 'delete'] })
}

/**
 * The roles a Member with `role` may give another Member whose role is
 * `targetRole`, or none: owners give any role to anyone, admins give admin or
 * staff to non-owners. Mirrors the plugin's update and remove rules, for the UI.
 */
export function assignableRoles(role: string, targetRole: string): readonly MemberRole[] {
  if (role === 'owner') return ['owner', ...invitableRoles]
  if (!canManageMembers(role) || targetRole === 'owner') return []
  return invitableRoles
}

/** Whether a Member with `role` may create and edit the Org's Events. Every Member may see them. */
export function canManageEvents(role: string) {
  return role === 'owner' || role === 'admin'
}

/** Whether a Member with `role` may connect and disconnect the Org's Stripe account. Every Member sees its status. */
export function canManagePayments(role: string) {
  return role === 'owner'
}
