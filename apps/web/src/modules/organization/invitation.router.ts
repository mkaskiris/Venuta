import { ORPCError } from '@orpc/server'
import { listOpenInvitationsOfOrg, listOpenInvitationsTo, pageByDate } from '@venuta/core'
import { APIError } from 'better-auth/api'
import { z } from 'zod'
import { canInvite } from '#/auth/roles'
import { authed, orgScopedWith, pub } from '#/orpc/procedures'

// Reads only. Inviting, answering and revoking go through the organization
// plugin's endpoints (#/auth/auth.server).
export const invitation = {
  /** The Org's open invitations, a page at a time, for its owners and admins. */
  listOfOrg: orgScopedWith(pageByDate.shape).handler(({ context, input }) => {
    if (!canInvite(context.role)) throw new ORPCError('FORBIDDEN')
    return listOpenInvitationsOfOrg(context.getDb(), context.org.id, input)
  }),

  /** The signed-in Person's open invitations to any Org, matched on their email address. */
  listMine: authed
    .input(pageByDate)
    .handler(({ context, input }) =>
      listOpenInvitationsTo(context.getDb(), context.person.email, input),
    ),

  /**
   * One invitation, as the page its email links to shows it. Each refusal is a
   * state rather than an error, so a server-rendered page can show it too.
   */
  get: pub.input(z.object({ id: z.string() })).handler(async ({ context, input }) => {
    if (!context.person) return { state: 'signedOut' } as const
    try {
      // The plugin shows it only to its recipient, and only while it is open.
      const found = await context
        .getAuth()
        .api.getInvitation({ query: { id: input.id }, headers: context.headers })
      return {
        state: 'open',
        orgName: found.organizationName,
        orgSlug: found.organizationSlug,
        inviterEmail: found.inviterEmail,
        role: found.role,
      } as const
    } catch (error) {
      if (!(error instanceof APIError)) throw error
      if (error.status === 'FORBIDDEN') return { state: 'someoneElse' } as const
      return { state: 'invalid' } as const
    }
  }),
}
