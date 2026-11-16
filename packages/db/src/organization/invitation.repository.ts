import { and, desc, eq, gt, lt, or, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { invitation, organization } from './organization.schema.ts'

/** A page of rows, newest first, and the cursor for the next page (null on the last). */
export type Page<T> = { items: T[]; nextCursor: string | null }

/** Where a page starts: after the invitation `cursor` (an id), `limit` rows at most. */
export type PageRequest = { cursor?: string | undefined; limit: number }

/** An open invitation as the Org's invitation list shows it. */
export type OrgInvitation = Pick<
  typeof invitation.$inferSelect,
  'id' | 'email' | 'role' | 'expiresAt'
>

/** An open invitation to a Person's address, with the inviting Org's name and slug. */
export type InvitationToPerson = Pick<typeof invitation.$inferSelect, 'id' | 'role'> & {
  orgName: (typeof organization.$inferSelect)['name']
  orgSlug: (typeof organization.$inferSelect)['slug']
}

/** Pending and not yet expired: the invitations that can still be accepted. */
const isOpen: SQL | undefined = and(
  eq(invitation.status, 'pending'),
  gt(invitation.expiresAt, sql`now()`),
)

/**
 * Rows after the invitation `cursor` in newest-first order, among the rows
 * `scope` allows. A cursor outside the scope matches nothing, so it ends the
 * list instead of reaching into another Org's rows.
 */
function after(cursor: string | undefined, scope: SQL | undefined): SQL | undefined {
  if (!cursor) return undefined
  const at = sql`(select ${invitation.createdAt} from ${invitation} where ${and(eq(invitation.id, cursor), scope)})`
  return or(
    lt(invitation.createdAt, at),
    and(eq(invitation.createdAt, at), lt(invitation.id, cursor)),
  )
}

function toPage<T extends { id: string }>(rows: T[], limit: number): Page<T> {
  const items = rows.slice(0, limit)
  return { items, nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null }
}

/** The Org's open invitations, newest first. */
export async function listOpenForOrg(
  db: Db,
  orgId: string,
  { cursor, limit }: PageRequest,
): Promise<Page<OrgInvitation>> {
  const scope = eq(invitation.organizationId, orgId)
  const rows = await db
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
    })
    .from(invitation)
    .where(and(scope, isOpen, after(cursor, scope)))
    .orderBy(desc(invitation.createdAt), desc(invitation.id))
    .limit(limit + 1)
  return toPage(rows, limit)
}

/**
 * The open invitations to `email`, from any Org, newest first, with the Org's
 * name and slug. Not scoped to one Org: it reads only invitations to the
 * address. The plugin stores addresses lowercased, so this matches any case.
 */
export async function listOpenForEmail(
  db: Db,
  email: string,
  { cursor, limit }: PageRequest,
): Promise<Page<InvitationToPerson>> {
  const scope = eq(invitation.email, email.toLowerCase())
  const rows = await db
    .select({
      id: invitation.id,
      role: invitation.role,
      orgName: organization.name,
      orgSlug: organization.slug,
    })
    .from(invitation)
    .innerJoin(organization, eq(organization.id, invitation.organizationId))
    .where(and(scope, isOpen, after(cursor, scope)))
    .orderBy(desc(invitation.createdAt), desc(invitation.id))
    .limit(limit + 1)
  return toPage(rows, limit)
}
