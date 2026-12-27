import { and, eq, gt, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, pageOrder, toPage } from '../paging.ts'
import { invitation, organization } from './organization.schema.ts'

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

/** The Org's open invitations, newest first. */
export async function listOpenForOrg(
  db: Db,
  orgId: string,
  { cursor, limit }: PageRequest,
): Promise<Page<OrgInvitation>> {
  const { sortValue, after, orderBy } = pageOrder(invitation.createdAt, invitation.id, 'desc')
  const rows = await db
    .select({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      sortValue,
    })
    .from(invitation)
    .where(and(eq(invitation.organizationId, orgId), isOpen, after(cursor)))
    .orderBy(...orderBy)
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
  const { sortValue, after, orderBy } = pageOrder(invitation.createdAt, invitation.id, 'desc')
  const rows = await db
    .select({
      id: invitation.id,
      role: invitation.role,
      orgName: organization.name,
      orgSlug: organization.slug,
      sortValue,
    })
    .from(invitation)
    .innerJoin(organization, eq(organization.id, invitation.organizationId))
    .where(and(eq(invitation.email, email.toLowerCase()), isOpen, after(cursor)))
    .orderBy(...orderBy)
    .limit(limit + 1)
  return toPage(rows, limit)
}
