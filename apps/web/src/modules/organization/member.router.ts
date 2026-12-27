import { ORPCError } from '@orpc/server'
import { listMembersOfOrg, pageByDate } from '@venuta/core'
import { canManageMembers } from '#/auth/roles'
import { orgScopedWith } from '#/orpc/procedures'

// Reads only. Changing roles, removing and leaving go through the organization
// plugin's endpoints (#/auth/auth.server), which hold the permission and last-owner rules.
export const member = {
  /** The Org's Members, a page at a time, for its owners and admins. */
  listOfOrg: orgScopedWith(pageByDate.shape).handler(({ context, input }) => {
    if (!canManageMembers(context.role)) throw new ORPCError('FORBIDDEN')
    return listMembersOfOrg(context.getDb(), context.org.id, input)
  }),
}
