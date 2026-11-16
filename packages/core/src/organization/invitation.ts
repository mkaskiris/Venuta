import type { Db } from '@venuta/db'
import * as invitations from '@venuta/db/organization/invitation.repository'
import { z } from 'zod'

/** Which page of open invitations to read: after `cursor` (from the last page), `limit` at most. */
export const invitationPageInput = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(50).default(20),
})

export type InvitationPageInput = z.infer<typeof invitationPageInput>

/**
 * The Org's open Invitations (pending and not expired), newest first, a page
 * at a time. Callers check that the reader may see them.
 */
export function listOpenInvitationsOfOrg(db: Db, orgId: string, page: InvitationPageInput) {
  return invitations.listOpenForOrg(db, orgId, page)
}

/** The open Invitations to a Person's email address, from any Org, newest first. */
export function listOpenInvitationsTo(db: Db, email: string, page: InvitationPageInput) {
  return invitations.listOpenForEmail(db, email, page)
}
