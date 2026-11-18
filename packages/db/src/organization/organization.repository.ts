import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { member, organization } from './organization.schema.ts'

const fields: Pick<typeof organization, 'id' | 'name' | 'slug' | 'logo'> = {
  id: organization.id,
  name: organization.name,
  slug: organization.slug,
  logo: organization.logo,
}

/** What the app shows of an Org. */
export type OrgFields = { id: string; name: string; slug: string; logo: string | null }

/** The Org with `orgId`, or undefined. */
export async function findById(db: Db, orgId: string): Promise<OrgFields | undefined> {
  const [row] = await db.select(fields).from(organization).where(eq(organization.id, orgId))
  return row
}

/**
 * The Org at `slug` and the Person's Member role in it, or undefined when there
 * is no such Org or the Person isn't its Member.
 */
export async function findMembership(
  db: Db,
  slug: string,
  personId: string,
): Promise<{ org: OrgFields; role: string } | undefined> {
  const [row] = await db
    .select({ org: fields, role: member.role })
    .from(organization)
    .innerJoin(member, eq(member.organizationId, organization.id))
    .where(and(eq(organization.slug, slug), eq(member.personId, personId)))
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
