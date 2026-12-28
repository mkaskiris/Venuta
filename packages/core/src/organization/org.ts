import { type Db, ok, type Result } from '@venuta/db'
import * as orgs from '@venuta/db/organization/organization.repository'
import type { ImageRefusal } from '../images/image-check.ts'
import type { ImageStore } from '../images/image-store.ts'
import { discardImage, storeImage } from '../images/stored-image.ts'

export type { OrgFields as Org } from '@venuta/db/organization/organization.repository'

/** The Org with `orgId`, or undefined. */
export function findOrg(db: Pick<Db, 'select'>, orgId: string) {
  return orgs.findById(db, orgId)
}

/** The name of each of the Orgs `orgIds`, by id. */
export async function orgNamesOf(db: Db, orgIds: string[]) {
  const found = orgIds.length ? await orgs.listNames(db, [...new Set(orgIds)]) : []
  return new Map(found.map(({ id, name }) => [id, name]))
}

/**
 * The Org at `orgSlug` and the Person's role in it, or undefined when there is
 * no such Org or the Person isn't its Member. Callers answer both cases the
 * same, so a non-Member can't learn which slugs exist.
 */
export function findOrgMembership(db: Db, orgSlug: string, personId: string) {
  return orgs.findMembership(db, orgSlug, personId)
}

/** The Orgs the Person is a Member of, by name, with their role in each. */
export function listOrgsOfPerson(db: Db, personId: string) {
  return orgs.listForPerson(db, personId)
}

/** Stores `file` as the Org's logo, or removes the logo when null, returning its key (docs/adr/0009). */
export async function setOrgLogo(
  db: Db,
  store: ImageStore,
  orgId: string,
  file: Blob | null,
): Promise<Result<string | null, ImageRefusal>> {
  const stored = file ? await storeImage(store, `orgs/${orgId}/logo`, file) : ok(null)
  if (!stored.ok) return stored
  const saved = await orgs.replaceLogo(db, orgId, stored.value)
  if (!saved) {
    if (stored.value) await discardImage(store, stored.value)
    throw new Error(`No Org ${orgId}`)
  }
  if (saved.replacedKey) await discardImage(store, saved.replacedKey)
  return stored
}
