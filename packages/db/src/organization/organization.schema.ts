import { sql } from 'drizzle-orm'
import { check, index, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'
import { timestamps } from '../columns.ts'
import { person } from '../identity/tables.ts'

// Better Auth organization plugin tables. Its `organizationId` field is the
// tenant column `org_id`; its `userId` is `personId`, renamed with
// `schema.member.fields.userId: 'personId'` in apps/web/src/auth/auth.server.ts. Keep
// the two in sync; Better Auth checks this schema at runtime.

/** An Org: the tenant that runs events. `/orgs/<slug>` is its home; the slug never changes. */
export const organization = pgTable(
  'organization',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    logo: text('logo'),
    /** JSON, as Better Auth stores it. */
    metadata: text('metadata'),
    /** Where attendees write for help, for free and paid Events alike. */
    supportEmail: text('support_email').notNull(),
    /** The Org's terms, hosted on its own site; an https URL. */
    termsUrl: text('terms_url'),
    // Ours, not Better Auth's: its adapter reads and writes only the fields it knows.
    paymentProvider: text('payment_provider', { enum: ['stripe'] }),
    /** The Org's Stripe account. Kept after a disconnect, as the account to reconnect. */
    paymentAccountId: text('payment_account_id'),
    /** Null while disconnected or never connected. */
    paymentConnectedAt: timestamp('payment_connected_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check('organization_payment_provider', sql`${table.paymentProvider} in ('stripe')`),
    check(
      'organization_payment_account',
      sql`(${table.paymentProvider} is null) = (${table.paymentAccountId} is null)`,
    ),
    check(
      'organization_payment_connected',
      sql`${table.paymentConnectedAt} is null or ${table.paymentAccountId} is not null`,
    ),
  ],
)

/** A Member: a Person's membership in an Org, with a role (owner, admin or staff). */
export const member = pgTable(
  'member',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('member_org_id_person_id_idx').on(table.organizationId, table.personId),
    index('member_person_id_idx').on(table.personId),
  ],
)

/**
 * An Invitation to become a Member of an Org with a role (admin or staff), sent
 * to an email address. Pending until accepted, rejected, revoked (`canceled`)
 * or past `expiresAt`.
 */
export const invitation = pgTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role'),
    status: text('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (table) => [
    index('invitation_org_id_idx').on(table.organizationId),
    index('invitation_email_idx').on(table.email),
  ],
)
