import { and, eq } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { member } from './organization.schema.ts'

/** The Person's Member role in the Org, or undefined if they aren't a Member. */
export async function findRole(
  db: Db,
  orgId: string,
  personId: string,
): Promise<string | undefined> {
  const [row] = await db
    .select({ role: member.role })
    .from(member)
    .where(and(eq(member.organizationId, orgId), eq(member.personId, personId)))
  return row?.role
}
