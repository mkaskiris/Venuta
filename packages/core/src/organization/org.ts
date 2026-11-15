import type { Db } from '@venuta/db'
import * as members from '@venuta/db/organization/member.repository'
import * as orgs from '@venuta/db/organization/organization.repository'

/** An Org as the app shows it. */
export interface Org {
  id: string
  name: string
  slug: string
}

/** An Org and the Person's Member role in it. */
export interface OrgMembership {
  org: Org
  role: string
}

/**
 * The Org at `orgSlug` and the Person's role in it, or undefined when there is
 * no such Org or the Person isn't its Member. Callers answer both cases the
 * same, so a non-Member can't learn which slugs exist.
 */
export async function findOrgMembership(
  db: Db,
  orgSlug: string,
  personId: string,
): Promise<OrgMembership | undefined> {
  const org = await orgs.findBySlug(db, orgSlug)
  if (!org) return undefined
  const role = await members.findRole(db, org.id, personId)
  return role ? { org, role } : undefined
}

/** The Orgs the Person is a Member of, by name. */
export function listOrgsOfPerson(db: Db, personId: string): Promise<Org[]> {
  return orgs.listForPerson(db, personId)
}
