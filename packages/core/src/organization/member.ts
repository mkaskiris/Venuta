import type { Db } from '@venuta/db'
import * as members from '@venuta/db/organization/member.repository'
import { findPersonsAsShown } from '../identity/index.ts'
import type { PageInput } from '../page.ts'

/**
 * The Org's Members with their name, email and role, in the order they
 * joined, a page at a time. Callers check that the reader may see them.
 */
export async function listMembersOfOrg(db: Db, orgId: string, page: PageInput) {
  const { items, nextCursor } = await members.listForOrg(db, orgId, page)
  const persons = await findPersonsAsShown(
    db,
    items.map((item) => item.personId),
  )
  return {
    items: items.map((item) => {
      const shown = persons.get(item.personId)
      if (!shown) throw new Error(`Person ${item.personId} not found`)
      return { ...item, ...shown }
    }),
    nextCursor,
  }
}
