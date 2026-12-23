import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import { timestamps } from '../columns.ts'
import { person } from '../identity/tables.ts'
import { organization } from '../organization/tables.ts'

/**
 * An Event run by an Org. Times are UTC instants shown in `time_zone` (IANA).
 * Its location is a venue (name and address) or an online join link, never both.
 * `short_code` identifies it in links across all Orgs (docs/adr/0004).
 */
export const event = pgTable(
  'event',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    coverKey: text('cover_key'),
    namedTickets: boolean('named_tickets').notNull().default(false),
    category: text('category').notNull().default(''),
    description: text('description').notNull().default(''),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    timeZone: text('time_zone').notNull(),
    status: text('status', { enum: ['draft', 'published', 'cancelled'] })
      .notNull()
      .default('draft'),
    venueName: text('venue_name'),
    venueAddress: text('venue_address'),
    onlineUrl: text('online_url'),
    shortCode: char('short_code', { length: 8 }).notNull().unique(),
    /** Its Ticket Types' and Orders' currency, an ISO 4217 code; `core` holds the list. */
    currency: varchar('currency', { length: 3 }).notNull(),
    /** When the agenda became public; null while it is hidden. */
    agendaPublishedAt: timestamp('agenda_published_at', { withTimezone: true }),
    /** Bumped by every update, so a write from an outdated copy is refused (docs/adr/0005). */
    version: integer('version')
      .notNull()
      .default(0)
      // Without it Drizzle runs $onUpdate on insert too, and `"event"."version"` fails there.
      .$defaultFn(() => 0)
      // Qualified: an UPDATE ... FROM ticket_type would make a bare `version` ambiguous.
      .$onUpdate(() => sql`"event"."version" + 1`),
    ...timestamps,
  },
  (table) => [
    index('event_org_id_starts_at_idx').on(table.organizationId, table.startsAt),
    // Target of tenant-owned foreign keys, which include org_id so they can't cross Orgs.
    unique('event_org_id_id_unique').on(table.organizationId, table.id),
    check('event_ends_after_start', sql`${table.endsAt} > ${table.startsAt}`),
    check(
      'event_one_location',
      sql`(${table.venueName} is not null and ${table.venueAddress} is not null and ${table.onlineUrl} is null)
        or (${table.onlineUrl} is not null and ${table.venueName} is null and ${table.venueAddress} is null)`,
    ),
    check('event_status', sql`${table.status} in ('draft', 'published', 'cancelled')`),
  ],
)

/** A kind of admission to an Event, with a price and an optional capacity. */
export const ticketType = pgTable(
  'ticket_type',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    /** VAT included, in the Event's currency's minor units. */
    priceCents: bigint('price_cents', { mode: 'number' }).notNull().default(0),
    /** VAT rate in basis points: 2100 is 21%. */
    vatRateBp: integer('vat_rate_bp').notNull().default(0),
    /** The most Registrations it takes; null for no limit. */
    capacity: integer('capacity'),
    /**
     * Its pending and active Registrations, kept by the same transaction that changes one,
     * so a write under the Event's lock checks capacity without counting them.
     */
    registeredCount: integer('registered_count').notNull().default(0),
    /**
     * Bumped by the edit only, not `$onUpdate` like the Event's: a Registration
     * changes `registered_count`, and that mustn't refuse an edit (docs/adr/0005).
     */
    version: integer('version').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    index('ticket_type_event_id_idx').on(table.eventId),
    // Target of registration's foreign key, which ties a Registration's Event to its Ticket Type's.
    unique('ticket_type_org_id_event_id_id_unique').on(
      table.organizationId,
      table.eventId,
      table.id,
    ),
    check('ticket_type_capacity_positive', sql`${table.capacity} > 0`),
    check('ticket_type_registered_count', sql`${table.registeredCount} >= 0`),
    check('ticket_type_price_cents', sql`${table.priceCents} >= 0`),
    check('ticket_type_vat_rate_bp', sql`${table.vatRateBp} between 0 and 10000`),
  ],
)

/**
 * One checkout of one or more Registrations for an Event, by the buyer
 * `person_id`. Its total is the sum of its Registrations' prices.
 */
export const order = pgTable(
  'order',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    totalCents: bigint('total_cents', { mode: 'number' }).notNull(),
    /** An ISO 4217 code; `core` holds the list and narrows what it reads. */
    currency: varchar('currency', { length: 3 }).notNull(),
    status: text('status', { enum: ['pending', 'completed', 'cancelled'] }).notNull(),
    /** Null when the Org had no terms URL or the Order was free. */
    acceptedTermsUrl: text('accepted_terms_url'),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    // Target of registration's foreign key, which keeps a Registration in its Order's Org and Event.
    unique('order_org_id_event_id_id_unique').on(table.organizationId, table.eventId, table.id),
    // Target of payment's foreign key, which keeps a payment in its Order's Org.
    unique('order_org_id_id_unique').on(table.organizationId, table.id),
    index('order_person_id_idx').on(table.personId),
    check('order_total_cents', sql`${table.totalCents} >= 0`),
    check('order_status', sql`${table.status} in ('pending', 'completed', 'cancelled')`),
  ],
)

/**
 * A ticket on one of the Event's Ticket Types. A named ticket can wait for
 * its Attendee to claim it before it is linked to a Person.
 */
export const registration = pgTable(
  'registration',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    ticketTypeId: text('ticket_type_id').notNull(),
    orderId: text('order_id').notNull(),
    personId: text('person_id').references(() => person.id, { onDelete: 'cascade' }),
    attendeeName: text('attendee_name'),
    attendeeEmail: text('attendee_email'),
    attendeeEmailChanges: integer('attendee_email_changes').notNull().default(0),
    version: integer('version').notNull().default(0),
    status: text('status', { enum: ['pending', 'active', 'cancelled'] })
      .notNull()
      .default('active'),
    /** The Ticket Type's price, VAT included, when it was sold. */
    priceCents: bigint('price_cents', { mode: 'number' }).notNull(),
    /** VAT rate in basis points: 2100 is 21%. */
    vatRateBp: integer('vat_rate_bp').notNull(),
    vatAmountCents: bigint('vat_amount_cents', { mode: 'number' }).notNull(),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    checkInToken: uuid('check_in_token').defaultRandom().notNull().unique(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    /** Who cancelled: the attendee, or else an organizer. Null once that Person is deleted. */
    cancelledBy: text('cancelled_by').references(() => person.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    foreignKey({
      // Named: the default name passes Postgres's 63-character limit and is cut short.
      name: 'registration_org_id_event_id_ticket_type_id_fk',
      columns: [table.organizationId, table.eventId, table.ticketTypeId],
      foreignColumns: [ticketType.organizationId, ticketType.eventId, ticketType.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'registration_org_id_event_id_order_id_fk',
      columns: [table.organizationId, table.eventId, table.orderId],
      foreignColumns: [order.organizationId, order.eventId, order.id],
    }).onDelete('cascade'),
    // Pending and active rows: a cancelled Registration stays in the attendee list.
    uniqueIndex('registration_event_id_person_id_active_unique')
      .on(table.eventId, table.personId)
      .where(sql`${table.status} in ('pending', 'active')`),
    uniqueIndex('registration_event_id_attendee_email_active_unique')
      .on(table.eventId, table.attendeeEmail)
      .where(sql`${table.status} in ('pending', 'active')`),
    index('registration_attendee_email_unclaimed_idx')
      .on(table.attendeeEmail)
      .where(sql`${table.personId} is null and ${table.status} in ('pending', 'active')`),
    index('registration_event_id_created_at_idx').on(
      table.eventId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('registration_person_id_idx').on(table.personId),
    index('registration_order_id_idx').on(table.orderId),
    check(
      'registration_attendee_details',
      sql`(${table.attendeeName} is null) = (${table.attendeeEmail} is null)`,
    ),
    check(
      'registration_claimed_is_named',
      sql`${table.personId} is null or ${table.attendeeEmail} is not null`,
    ),
    check('registration_status', sql`${table.status} in ('pending', 'active', 'cancelled')`),
    check('registration_price_cents', sql`${table.priceCents} >= 0`),
    check('registration_vat_rate_bp', sql`${table.vatRateBp} between 0 and 10000`),
    check('registration_vat_amount_cents', sql`${table.vatAmountCents} >= 0`),
    check(
      'registration_checked_in_at',
      // A cancelled Event's Registrations keep the Check-ins they had.
      sql`${table.checkedInAt} is null or ${table.status} in ('active', 'cancelled')`,
    ),
    check(
      'registration_cancelled_at',
      sql`(${table.status} = 'cancelled') = (${table.cancelledAt} is not null)`,
    ),
  ],
)

/**
 * The payment provider's charge for one paid Order, on the Org's own account
 * `provider_account_id`. The provider's ids arrive as the buyer goes through
 * Checkout: the session's when it is created, the payment's once they pay.
 */
export const payment = pgTable(
  'payment',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    orderId: text('order_id').notNull(),
    provider: text('provider', { enum: ['stripe'] }).notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    providerCheckoutId: text('provider_checkout_id'),
    providerPaymentId: text('provider_payment_id'),
    providerInvoiceId: text('provider_invoice_id'),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    /** An ISO 4217 code, its Order's. */
    currency: varchar('currency', { length: 3 }).notNull(),
    status: text('status', { enum: ['pending', 'succeeded', 'cancelled', 'expired'] }).notNull(),
    createdAt: timestamps.createdAt,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.orderId],
      foreignColumns: [order.organizationId, order.id],
    }).onDelete('cascade'),
    unique('payment_order_id_unique').on(table.orderId),
    // Target of refund's foreign key, which keeps a refund in its payment's Org.
    unique('payment_org_id_id_unique').on(table.organizationId, table.id),
    unique('payment_provider_checkout_id_unique').on(table.provider, table.providerCheckoutId),
    unique('payment_provider_payment_id_unique').on(table.provider, table.providerPaymentId),
    unique('payment_provider_invoice_id_unique').on(table.provider, table.providerInvoiceId),
    check('payment_provider', sql`${table.provider} in ('stripe')`),
    check('payment_amount_cents', sql`${table.amountCents} > 0`),
    check(
      'payment_status',
      sql`${table.status} in ('pending', 'succeeded', 'cancelled', 'expired')`,
    ),
  ],
)

/**
 * Money returned on a payment, made by the organizer in the provider's
 * dashboard. Each row is what the provider last returned when Venuta fetched
 * it; `created_at` is the provider's.
 */
export const refund = pgTable(
  'refund',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    paymentId: text('payment_id').notNull(),
    providerRefundId: text('provider_refund_id').notNull().unique(),
    amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
    status: text('status', { enum: ['pending', 'succeeded', 'failed'] }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.paymentId],
      foreignColumns: [payment.organizationId, payment.id],
    }).onDelete('cascade'),
    index('refund_payment_id_idx').on(table.paymentId),
    check('refund_amount_cents', sql`${table.amountCents} > 0`),
    check('refund_status', sql`${table.status} in ('pending', 'succeeded', 'failed')`),
  ],
)

/** A Speaker's details on one Event. Every Event keeps its own copy. */
export const eventSpeaker = pgTable(
  'event_speaker',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    /** The same on every copy of one human within the Org. No table holds it. */
    speakerId: text('speaker_id').notNull(),
    name: text('name').notNull(),
    headline: text('headline').notNull().default(''),
    company: text('company').notNull().default(''),
    bio: text('bio').notNull().default(''),
    photoKey: text('photo_key'),
    /** The order in the Event's list. Not unique: ties break by `id`. */
    position: integer('position').notNull(),
    /** Bumped by an edit of the details or photo, not `$onUpdate`: reordering mustn't refuse an edit. */
    version: integer('version').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    // Target of session_speaker's foreign key, which keeps a Session to its own Event's Speakers.
    unique('event_speaker_org_id_event_id_id_unique').on(
      table.organizationId,
      table.eventId,
      table.id,
    ),
    unique('event_speaker_event_id_speaker_id_unique').on(table.eventId, table.speakerId),
    index('event_speaker_org_id_speaker_id_idx').on(table.organizationId, table.speakerId),
  ],
)

/** A Session on an Event's agenda. Named so it isn't confused with `auth_session`. */
export const agendaSession = pgTable(
  'agenda_session',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    /** 1 is the Event's start date, so moving the Event moves its agenda. */
    day: integer('day').notNull(),
    /** Clock times in the Event's time zone. An end before the start is on the next day. */
    startsAt: time('starts_at').notNull(),
    endsAt: time('ends_at').notNull(),
    room: text('room').notNull().default(''),
    /** Bumped by an edit, including one that changes only its Speakers. */
    version: integer('version').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    // Target of session_speaker's foreign key.
    unique('agenda_session_org_id_event_id_id_unique').on(
      table.organizationId,
      table.eventId,
      table.id,
    ),
    check('agenda_session_day', sql`${table.day} between 0 and 1000`),
    check('agenda_session_ends_at', sql`${table.endsAt} <> ${table.startsAt}`),
  ],
)

/** Who speaks in a Session. Both sides share `event_id`, so they are on the same Event. */
export const sessionSpeaker = pgTable(
  'session_speaker',
  {
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    sessionId: text('session_id').notNull(),
    eventSpeakerId: text('event_speaker_id').notNull(),
    /** The order within the Session. */
    position: integer('position').notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.eventSpeakerId] }),
    // Both named: the default names pass Postgres's 63-character limit.
    foreignKey({
      name: 'session_speaker_org_id_event_id_session_id_fk',
      columns: [table.organizationId, table.eventId, table.sessionId],
      foreignColumns: [agendaSession.organizationId, agendaSession.eventId, agendaSession.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'session_speaker_org_id_event_id_event_speaker_id_fk',
      columns: [table.organizationId, table.eventId, table.eventSpeakerId],
      foreignColumns: [eventSpeaker.organizationId, eventSpeaker.eventId, eventSpeaker.id],
    }).onDelete('cascade'),
    index('session_speaker_event_speaker_id_idx').on(table.eventSpeakerId),
  ],
)
