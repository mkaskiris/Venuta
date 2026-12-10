import type { Db } from '@venuta/db'
import * as orgs from '@venuta/db/organization/organization.repository'

export type { OrgFields as Org } from '@venuta/db/organization/organization.repository'

/** The Org with `orgId`, or undefined. */
export function findOrg(db: Pick<Db, 'select'>, orgId: string) {
  return orgs.findById(db, orgId)
}

/**
 * The Org at `orgSlug` and the Person's role in it, or undefined when there is
 * no such Org or the Person isn't its Member. Callers answer both cases the
 * same, so a non-Member can't learn which slugs exist.
 */
export function findOrgMembership(db: Db, orgSlug: string, personId: string) {
  return orgs.findMembership(db, orgSlug, personId)
}

/** The Orgs the Person is a Member of, by name. */
export function listOrgsOfPerson(db: Db, personId: string) {
  return orgs.listForPerson(db, personId)
}
