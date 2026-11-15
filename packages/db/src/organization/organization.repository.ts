import { asc, eq } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { member, organization } from './organization.schema.ts'

const fields = { id: organization.id, name: organization.name, slug: organization.slug }

/** What the app shows of an Org. */
export type OrgFields = { id: string; name: string; slug: string }

export async function findBySlug(db: Db, slug: string): Promise<OrgFields | undefined> {
  const [row] = await db.select(fields).from(organization).where(eq(organization.slug, slug))
  return row
}

/**
 * The Orgs a Person is a Member of, by name. Not scoped to one Org: it reads
 * only the Person's own memberships.
 */
export function listForPerson(db: Db, personId: string): Promise<OrgFields[]> {
  return db
    .select(fields)
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(eq(member.personId, personId))
    .orderBy(asc(organization.name), asc(organization.slug))
}
