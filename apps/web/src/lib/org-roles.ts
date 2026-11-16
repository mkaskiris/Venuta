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
 * (#/lib/auth) and its client (#/lib/auth-client).
 */
export const memberRoles = {
  owner: ac.newRole(ownerAc.statements),
  admin: ac.newRole(adminAc.statements),
  staff: ac.newRole(memberAc.statements),
}

/** The roles an invitation may give. Only an Org's creator is its owner. */
export const invitableRoles = ['admin', 'staff'] as const

/**
 * Whether a Member with `role` may edit the Org's name and logo. Mirrors the
 * organization plugin's `organization: ["update"]` permission (owner and admin),
 * which is what the server enforces.
 */
export function canEditOrg(role: string) {
  return role === 'owner' || role === 'admin'
}

/**
 * Whether a Member with `role` may invite Members and see and revoke pending
 * invitations. Mirrors the plugin's `invitation: ["create", "cancel"]`
 * permission (owner and admin), which is what the server enforces.
 */
export function canInvite(role: string) {
  return role === 'owner' || role === 'admin'
}
