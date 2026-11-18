import { and, asc, eq, gt, or, type SQL, sql } from 'drizzle-orm'
import { person } from '../identity/index.ts'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import { member } from './organization.schema.ts'

/** A Member as the Org's Member list shows it; `id` is the Member's, `personId` the Person's. */
export type OrgMember = Pick<typeof member.$inferSelect, 'id' | 'personId' | 'role'> &
  Pick<typeof person.$inferSelect, 'name' | 'email'>

/**
 * Rows after the Member `cursor` in oldest-first order, among the rows `scope`
 * allows. A cursor outside the scope matches nothing, so it ends the list
 * instead of reaching into another Org's rows.
 */
function after(cursor: string | undefined, scope: SQL | undefined): SQL | undefined {
  if (!cursor) return undefined
  const at = sql`(select ${member.createdAt} from ${member} where ${and(eq(member.id, cursor), scope)})`
  return or(gt(member.createdAt, at), and(eq(member.createdAt, at), gt(member.id, cursor)))
}

/** The Org's Members, in the order they joined. */
export async function listForOrg(
  db: Db,
  orgId: string,
  { cursor, limit }: PageRequest,
): Promise<Page<OrgMember>> {
  const scope = eq(member.organizationId, orgId)
  const rows = await db
    .select({
      id: member.id,
      personId: member.personId,
      name: person.name,
      email: person.email,
      role: member.role,
    })
    .from(member)
    .innerJoin(person, eq(person.id, member.personId))
    .where(and(scope, after(cursor, scope)))
    .orderBy(asc(member.createdAt), asc(member.id))
    .limit(limit + 1)
  return toPage(rows, limit)
}
