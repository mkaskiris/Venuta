import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { member, organization } from './organization.schema.ts'

const fields: Pick<
  typeof organization,
  'id' | 'name' | 'slug' | 'supportEmail' | 'termsUrl' | 'logo'
> = {
  id: organization.id,
  name: organization.name,
  slug: organization.slug,
  supportEmail: organization.supportEmail,
  termsUrl: organization.termsUrl,
  logo: organization.logo,
}

/** What the app shows of an Org. */
export type OrgFields = {
  id: string
  name: string
  slug: string
  supportEmail: string
  termsUrl: string | null
  /** The logo's object key. */
  logo: string | null
}

/** The Org with `orgId`, or undefined. */
export async function findById(
  db: Pick<Db, 'select'>,
  orgId: string,
): Promise<OrgFields | undefined> {
  const [row] = await db.select(fields).from(organization).where(eq(organization.id, orgId))
  return row
}

/** The names of the Orgs `orgIds`, which every visitor may see. */
export function listNames(db: Db, orgIds: string[]): Promise<Pick<OrgFields, 'id' | 'name'>[]> {
  return db
    .select({ id: organization.id, name: organization.name })
    .from(organization)
    .where(inArray(organization.id, orgIds))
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
 * The Orgs a Person is a Member of, by name, with their role in each. Not scoped to one Org:
 * it reads only the Person's own memberships.
 */
export function listForPerson(db: Db, personId: string): Promise<(OrgFields & { role: string })[]> {
  return db
    .select({ ...fields, role: member.role })
    .from(member)
    .innerJoin(organization, eq(member.organizationId, organization.id))
    .where(eq(member.personId, personId))
    .orderBy(asc(organization.name), asc(organization.slug))
}

/**
 * Sets the Org's logo key, returning the key it had, or undefined if there is no such Org.
 * Locks the row, so of two calls at once each returns a different old key.
 */
export function replaceLogo(
  db: Db,
  orgId: string,
  logo: string | null,
): Promise<{ replacedKey: string | null } | undefined> {
  return db.transaction(async (tx) => {
    const own = eq(organization.id, orgId)
    const [before] = await tx
      .select({ replacedKey: organization.logo })
      .from(organization)
      .where(own)
      .for('no key update')
    if (before) await tx.update(organization).set({ logo }).where(own)
    return before
  })
}

/** The Org's Stripe account: the one connected, or the previous one while disconnected. */
export type OrgPaymentAccount = { accountId: string | null; connected: boolean }

/** Takes a transaction too, such as an Event's lock's. */
export async function findPaymentAccount(
  db: Pick<Db, 'select'>,
  orgId: string,
): Promise<OrgPaymentAccount> {
  const [row] = await db
    .select({
      accountId: organization.paymentAccountId,
      connected: sql<boolean>`${organization.paymentConnectedAt} is not null`,
    })
    .from(organization)
    .where(eq(organization.id, orgId))
  if (!row) throw new Error(`No Org ${orgId}`)
  return row
}

/**
 * Stores `accountId` as the Org's connected Stripe account, only while the Org
 * is disconnected and still has `replacing` (null: no account yet), so of two
 * at once only the first lands (docs/adr/0005-concurrent-writes.md). Returns
 * the account the Org has afterwards, whichever call stored it.
 */
export async function storePaymentAccount(
  db: Db,
  orgId: string,
  replacing: string | null,
  accountId: string,
): Promise<OrgPaymentAccount> {
  await db
    .update(organization)
    .set({ paymentProvider: 'stripe', paymentAccountId: accountId, paymentConnectedAt: sql`now()` })
    .where(
      and(
        eq(organization.id, orgId),
        isNull(organization.paymentConnectedAt),
        replacing === null
          ? isNull(organization.paymentAccountId)
          : eq(organization.paymentAccountId, replacing),
      ),
    )
  return findPaymentAccount(db, orgId)
}

/** Connects the Org's stored Stripe account again; a no-op while it's connected. */
export async function markPaymentAccountConnected(
  db: Db,
  orgId: string,
  accountId: string,
): Promise<OrgPaymentAccount> {
  await db
    .update(organization)
    .set({ paymentConnectedAt: sql`now()` })
    .where(
      and(
        eq(organization.id, orgId),
        eq(organization.paymentAccountId, accountId),
        isNull(organization.paymentConnectedAt),
      ),
    )
  return findPaymentAccount(db, orgId)
}

/** Disconnects the Org's Stripe account, keeping its id as the previous account. */
export async function markPaymentAccountDisconnected(db: Db, orgId: string): Promise<void> {
  await db.update(organization).set({ paymentConnectedAt: null }).where(eq(organization.id, orgId))
}
