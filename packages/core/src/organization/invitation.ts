import type { Db } from '@venuta/db'
import * as invitations from '@venuta/db/organization/invitation.repository'
import type { PageInput } from '../page.ts'

/**
 * The Org's open Invitations (pending and not expired), newest first, a page
 * at a time. Callers check that the reader may see them.
 */
export function listOpenInvitationsOfOrg(db: Db, orgId: string, page: PageInput) {
  return invitations.listOpenForOrg(db, orgId, page)
}

/** The open Invitations to a Person's email address, from any Org, newest first. */
export function listOpenInvitationsTo(db: Db, email: string, page: PageInput) {
  return invitations.listOpenForEmail(db, email, page)
}
