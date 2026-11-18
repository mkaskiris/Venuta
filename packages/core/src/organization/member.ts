import type { Db } from '@venuta/db'
import * as members from '@venuta/db/organization/member.repository'
import type { PageInput } from '../page.ts'

/**
 * The Org's Members with their name, email and role, in the order they
 * joined, a page at a time. Callers check that the reader may see them.
 */
export function listMembersOfOrg(db: Db, orgId: string, page: PageInput) {
  return members.listForOrg(db, orgId, page)
}
