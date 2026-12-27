import { and, eq } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, pageOrder, toPage } from '../paging.ts'
import { member } from './organization.schema.ts'

/** A Member in the Org's Member list; `id` is the Member's, `personId` the Person's. */
export type OrgMember = Pick<typeof member.$inferSelect, 'id' | 'personId' | 'role'>

/** The Org's Members, in the order they joined. */
export async function listForOrg(
  db: Db,
  orgId: string,
  { cursor, limit }: PageRequest,
): Promise<Page<OrgMember>> {
  const { sortValue, after, orderBy } = pageOrder(member.createdAt, member.id, 'asc')
  const rows = await db
    .select({ id: member.id, personId: member.personId, role: member.role, sortValue })
    .from(member)
    .where(and(eq(member.organizationId, orgId), after(cursor)))
    .orderBy(...orderBy)
    .limit(limit + 1)
  return toPage(rows, limit)
}
