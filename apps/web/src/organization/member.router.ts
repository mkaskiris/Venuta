import { ORPCError } from '@orpc/server'
import { listMembersOfOrg, pageInput } from '@venuta/core'
import { canManageMembers } from '#/organization/org-roles'
import { orgScopedWith } from '#/orpc/procedures'

// Reads only. Changing roles, removing and leaving go through the organization
// plugin's endpoints (#/identity/auth.server), which hold the permission and last-owner rules.
export const member = {
  /** The Org's Members, a page at a time, for its owners and admins. */
  listOfOrg: orgScopedWith(pageInput.shape).handler(({ context, input }) => {
    if (!canManageMembers(context.role)) throw new ORPCError('FORBIDDEN')
    return listMembersOfOrg(context.getDb(), context.org.id, input)
  }),
}
