import { ORPCError } from '@orpc/server'
import { listOpenInvitationsOfOrg, listOpenInvitationsTo, pageInput } from '@venuta/core'
import { canInvite } from '#/organization/org-roles'
import { authed, orgScopedWith } from '#/orpc/procedures'

// Reads only. Inviting, answering and revoking go through the organization
// plugin's endpoints (#/identity/auth.server).
export const invitation = {
  /** The Org's open invitations, a page at a time, for its owners and admins. */
  listOfOrg: orgScopedWith(pageInput.shape).handler(({ context, input }) => {
    if (!canInvite(context.role)) throw new ORPCError('FORBIDDEN')
    return listOpenInvitationsOfOrg(context.getDb(), context.org.id, input)
  }),

  /** The signed-in Person's open invitations to any Org, matched on their email address. */
  listMine: authed
    .input(pageInput)
    .handler(({ context, input }) =>
      listOpenInvitationsTo(context.getDb(), context.person.email, input),
    ),
}
