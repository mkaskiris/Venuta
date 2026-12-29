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
  uuid,
  varchar,
} from 'drizzle-orm/pg-core'
import { bumpedVersion, timestamps } from '../columns.ts'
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
    bannerKey: text('banner_key'),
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
    /** How many days before the start day details close; null for when the Event ends. */
    detailsCloseDaysBefore: integer('details_close_days_before'),
    version: bumpedVersion('event'),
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
    check('event_details_close_days_before', sql`${table.detailsCloseDaysBefore} between 1 and 90`),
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
    /** Whole Event, the days in `ticket_type_day`, or `session_count` Sessions the Buyer picks. */
    admits: text('admits', { enum: ['event', 'days', 'sessions'] })
      .notNull()
      .default('event'),
    sessionCount: integer('session_count'),
    /**
     * Which Sessions with places it covers: any, or those in `ticket_type_session`. Stored, or
     * deleting the last listed Session would make it cover all of them.
     */
    sessionScope: text('session_scope', { enum: ['any', 'listed'] })
      .notNull()
      .default('any'),
    salesStartAt: timestamp('sales_start_at', { withTimezone: true }),
    salesEndAt: timestamp('sales_end_at', { withTimezone: true }),
    /** The colours of its ticket. */
    look: text('look', { enum: ['aurora', 'gold', 'frost', 'ember', 'violet'] })
      .notNull()
      .default('aurora'),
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
    check('ticket_type_look', sql`${table.look} in ('aurora', 'gold', 'frost', 'ember', 'violet')`),
    check('ticket_type_vat_rate_bp', sql`${table.vatRateBp} between 0 and 10000`),
    check('ticket_type_admits', sql`${table.admits} in ('event', 'days', 'sessions')`),
    check(
      'ticket_type_session_count',
      sql`(${table.admits} = 'sessions') = (${table.sessionCount} is not null)
        and ${table.sessionCount} between 1 and 20`,
    ),
    check('ticket_type_session_scope', sql`${table.sessionScope} in ('any', 'listed')`),
    check('ticket_type_sales_end_after_start', sql`${table.salesEndAt} > ${table.salesStartAt}`),
  ],
)

/** The agenda days a Ticket Type that admits to `days` is for. */
export const ticketTypeDay = pgTable(
  'ticket_type_day',
  {
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    ticketTypeId: text('ticket_type_id').notNull(),
    /** Counted like a Session's: 1 is the Event's start date. */
    day: integer('day').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ticketTypeId, table.day] }),
    // Named: the default name passes Postgres's 63-character limit.
    foreignKey({
      name: 'ticket_type_day_org_id_event_id_ticket_type_id_fk',
      columns: [table.organizationId, table.eventId, table.ticketTypeId],
      foreignColumns: [ticketType.organizationId, ticketType.eventId, ticketType.id],
    }).onDelete('cascade'),
    check('ticket_type_day_day', sql`${table.day} between 0 and 1000`),
  ],
)

export const promoCode = pgTable(
  'promo_code',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    code: text('code').notNull(),
    /** Percentage off in basis points: 2500 is 25%. */
    discountBp: integer('discount_bp'),
    discountCents: bigint('discount_cents', { mode: 'number' }),
    /** Used places are counted from Registrations under the Event's lock, not stored. */
    maxTickets: integer('max_tickets'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    turnedOffAt: timestamp('turned_off_at', { withTimezone: true }),
    version: bumpedVersion('promo_code'),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    unique('promo_code_event_id_code_unique').on(table.eventId, table.code),
    unique('promo_code_org_id_event_id_id_unique').on(
      table.organizationId,
      table.eventId,
      table.id,
    ),
    check('promo_code_discount_bp', sql`${table.discountBp} between 1 and 10000`),
    check('promo_code_discount_cents', sql`${table.discountCents} > 0`),
    check(
      'promo_code_one_discount',
      sql`num_nonnulls(${table.discountBp}, ${table.discountCents}) <= 1`,
    ),
    check('promo_code_max_tickets', sql`${table.maxTickets} > 0`),
    check('promo_code_ends_after_start', sql`${table.endsAt} > ${table.startsAt}`),
    check('promo_code_code', sql`${table.code} ~ '^[A-Z0-9_-]{2,40}$'`),
  ],
)

/** The Ticket Types a promo code is limited to. No rows means it covers all of them. */
export const promoCodeTicketType = pgTable(
  'promo_code_ticket_type',
  {
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    promoCodeId: text('promo_code_id').notNull(),
    ticketTypeId: text('ticket_type_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.promoCodeId, table.ticketTypeId] }),
    foreignKey({
      name: 'promo_code_ticket_type_org_id_event_id_promo_code_id_fk',
      columns: [table.organizationId, table.eventId, table.promoCodeId],
      foreignColumns: [promoCode.organizationId, promoCode.eventId, promoCode.id],
    }).onDelete('cascade'),
    // No cascade: losing its last row would make a limited code cover every Ticket Type.
    // Deferred to commit in the migration (Drizzle can't say so), or deleting an Event fails.
    foreignKey({
      name: 'promo_code_ticket_type_org_id_event_id_ticket_type_id_fk',
      columns: [table.organizationId, table.eventId, table.ticketTypeId],
      foreignColumns: [ticketType.organizationId, ticketType.eventId, ticketType.id],
    }),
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
    promoCodeId: text('promo_code_id'),
    personId: text('person_id').references(() => person.id, { onDelete: 'cascade' }),
    attendeeName: text('attendee_name'),
    attendeeEmail: text('attendee_email'),
    attendeeEmailChanges: integer('attendee_email_changes').notNull().default(0),
    version: integer('version').notNull().default(0),
    status: text('status', { enum: ['pending', 'active', 'cancelled'] })
      .notNull()
      .default('active'),
    /** The Ticket Type's price when it was sold, VAT included, after any promo code's discount. */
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
    foreignKey({
      name: 'registration_org_id_event_id_promo_code_id_fk',
      columns: [table.organizationId, table.eventId, table.promoCodeId],
      foreignColumns: [promoCode.organizationId, promoCode.eventId, promoCode.id],
    }),
    // Target of registration_answer's foreign key, which keeps an answer in its ticket's Event.
    unique('registration_org_id_event_id_id_unique').on(
      table.organizationId,
      table.eventId,
      table.id,
    ),
    // Pending and active rows: a cancelled Registration stays in the attendee list.
    index('registration_event_id_person_id_active_idx')
      .on(table.eventId, table.personId)
      .where(sql`${table.status} in ('pending', 'active')`),
    index('registration_event_id_attendee_email_active_idx')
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
    index('registration_promo_code_id_idx')
      .on(table.promoCodeId)
      .where(sql`${table.promoCodeId} is not null`),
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

/** A Performer's details on one Event. Every Event keeps its own copy. */
export const eventPerformer = pgTable(
  'event_performer',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    /** The same on every copy of one human within the Org. No table holds it. */
    performerId: text('performer_id').notNull(),
    kind: text('kind', { enum: ['speaker', 'instructor', 'host', 'artist'] })
      .notNull()
      .default('speaker'),
    name: text('name').notNull(),
    headline: text('headline').notNull().default(''),
    company: text('company').notNull().default(''),
    bio: text('bio').notNull().default(''),
    photoKey: text('photo_key'),
    position: integer('position').notNull(),
    /** Bumped by an edit only, not `$onUpdate`: reordering mustn't refuse an edit. */
    version: integer('version').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    unique('event_performer_org_id_event_id_id_unique').on(
      table.organizationId,
      table.eventId,
      table.id,
    ),
    unique('event_performer_event_id_performer_id_unique').on(table.eventId, table.performerId),
    index('event_performer_org_id_performer_id_idx').on(table.organizationId, table.performerId),
    check(
      'event_performer_kind',
      sql`${table.kind} in ('speaker', 'instructor', 'host', 'artist')`,
    ),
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
    /**
     * How many people it takes, each with a row in `session_place`; null when it is open to
     * every ticket that covers its day.
     */
    places: integer('places'),
    version: integer('version').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    unique('agenda_session_org_id_event_id_id_unique').on(
      table.organizationId,
      table.eventId,
      table.id,
    ),
    check('agenda_session_day', sql`${table.day} between 0 and 1000`),
    check('agenda_session_ends_at', sql`${table.endsAt} <> ${table.startsAt}`),
    check('agenda_session_places', sql`${table.places} > 0`),
  ],
)

/** The Sessions a Ticket Type whose `session_scope` is `listed` covers. */
export const ticketTypeSession = pgTable(
  'ticket_type_session',
  {
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    ticketTypeId: text('ticket_type_id').notNull(),
    sessionId: text('session_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ticketTypeId, table.sessionId] }),
    // Both named: the default names pass Postgres's 63-character limit.
    foreignKey({
      name: 'ticket_type_session_org_id_event_id_ticket_type_id_fk',
      columns: [table.organizationId, table.eventId, table.ticketTypeId],
      foreignColumns: [ticketType.organizationId, ticketType.eventId, ticketType.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'ticket_type_session_org_id_event_id_session_id_fk',
      columns: [table.organizationId, table.eventId, table.sessionId],
      foreignColumns: [agendaSession.organizationId, agendaSession.eventId, agendaSession.id],
    }).onDelete('cascade'),
    index('ticket_type_session_session_id_idx').on(table.sessionId),
  ],
)

/**
 * A Registration's place in a Session, taken only while the Registration is pending or active:
 * count through it, under the Event's lock. A cancelled one keeps its rows.
 */
export const sessionPlace = pgTable(
  'session_place',
  {
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    registrationId: text('registration_id').notNull(),
    sessionId: text('session_id').notNull(),
    /** Its Check-in at the Session, apart from the Registration's at the entrance. */
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.registrationId, table.sessionId] }),
    // Both named: the default names pass Postgres's 63-character limit.
    foreignKey({
      name: 'session_place_org_id_event_id_registration_id_fk',
      columns: [table.organizationId, table.eventId, table.registrationId],
      foreignColumns: [registration.organizationId, registration.eventId, registration.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'session_place_org_id_event_id_session_id_fk',
      columns: [table.organizationId, table.eventId, table.sessionId],
      foreignColumns: [agendaSession.organizationId, agendaSession.eventId, agendaSession.id],
    }).onDelete('cascade'),
    index('session_place_session_id_idx').on(table.sessionId),
  ],
)

/** Who is on in a Session. Both sides share `event_id`, so they are on the same Event. */
export const sessionPerformer = pgTable(
  'session_performer',
  {
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    sessionId: text('session_id').notNull(),
    eventPerformerId: text('event_performer_id').notNull(),
    position: integer('position').notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.eventPerformerId] }),
    // Both named: the default names pass Postgres's 63-character limit.
    foreignKey({
      name: 'session_performer_org_id_event_id_session_id_fk',
      columns: [table.organizationId, table.eventId, table.sessionId],
      foreignColumns: [agendaSession.organizationId, agendaSession.eventId, agendaSession.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'session_performer_org_id_event_id_event_performer_id_fk',
      columns: [table.organizationId, table.eventId, table.eventPerformerId],
      foreignColumns: [eventPerformer.organizationId, eventPerformer.eventId, eventPerformer.id],
    }).onDelete('cascade'),
    index('session_performer_event_performer_id_idx').on(table.eventPerformerId),
  ],
)

export const registrationQuestion = pgTable(
  'registration_question',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    label: text('label').notNull(),
    type: text('type', { enum: ['short_text', 'pick_one', 'pick_several'] }).notNull(),
    /** The ready-made question it started as; null for the organizer's own. */
    preset: text('preset', { enum: ['company', 'job_title', 'dietary', 'accessibility'] }),
    /** When it became required; null while it is optional. */
    requiredSince: timestamp('required_since', { withTimezone: true }),
    position: integer('position').notNull(),
    /** Bumped by an edit of it or its choices, not `$onUpdate`: reordering mustn't refuse an edit. */
    version: integer('version').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.eventId],
      foreignColumns: [event.organizationId, event.id],
    }).onDelete('cascade'),
    unique('registration_question_org_id_event_id_id_unique').on(
      table.organizationId,
      table.eventId,
      table.id,
    ),
    unique('registration_question_event_id_preset_unique').on(table.eventId, table.preset),
    check(
      'registration_question_type',
      sql`${table.type} in ('short_text', 'pick_one', 'pick_several')`,
    ),
    check(
      'registration_question_preset',
      sql`${table.preset} in ('company', 'job_title', 'dietary', 'accessibility')`,
    ),
  ],
)

export const registrationQuestionChoice = pgTable(
  'registration_question_choice',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    questionId: text('question_id').notNull(),
    label: text('label').notNull(),
    position: integer('position').notNull(),
    ...timestamps,
  },
  (table) => [
    // Both named: the default names pass Postgres's 63-character limit.
    foreignKey({
      name: 'registration_question_choice_org_id_event_id_question_id_fk',
      columns: [table.organizationId, table.eventId, table.questionId],
      foreignColumns: [
        registrationQuestion.organizationId,
        registrationQuestion.eventId,
        registrationQuestion.id,
      ],
    }).onDelete('cascade'),
    unique('registration_question_choice_org_event_question_id_unique').on(
      table.organizationId,
      table.eventId,
      table.questionId,
      table.id,
    ),
  ],
)

/** No row while unanswered. `core` checks that the rows fit the question's type. */
export const registrationAnswer = pgTable(
  'registration_answer',
  {
    id: text('id').primaryKey(),
    organizationId: text('org_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    registrationId: text('registration_id').notNull(),
    questionId: text('question_id').notNull(),
    choiceId: text('choice_id'),
    text: text('text'),
    ...timestamps,
  },
  (table) => [
    // All named: the default names pass Postgres's 63-character limit.
    foreignKey({
      name: 'registration_answer_org_id_event_id_registration_id_fk',
      columns: [table.organizationId, table.eventId, table.registrationId],
      foreignColumns: [registration.organizationId, registration.eventId, registration.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'registration_answer_org_id_event_id_question_id_fk',
      columns: [table.organizationId, table.eventId, table.questionId],
      foreignColumns: [
        registrationQuestion.organizationId,
        registrationQuestion.eventId,
        registrationQuestion.id,
      ],
    }).onDelete('cascade'),
    // No action, not restrict: it is checked after the cascades, so deleting the question
    // still removes both, while a picked choice can't be deleted alone.
    foreignKey({
      name: 'registration_answer_org_id_event_id_question_id_choice_id_fk',
      columns: [table.organizationId, table.eventId, table.questionId, table.choiceId],
      foreignColumns: [
        registrationQuestionChoice.organizationId,
        registrationQuestionChoice.eventId,
        registrationQuestionChoice.questionId,
        registrationQuestionChoice.id,
      ],
    }),
    unique('registration_answer_registration_question_choice_unique')
      .on(table.registrationId, table.questionId, table.choiceId)
      .nullsNotDistinct(),
    index('registration_answer_question_id_choice_id_idx').on(table.questionId, table.choiceId),
    check(
      'registration_answer_choice_or_text',
      sql`num_nonnulls(${table.choiceId}, ${table.text}) = 1 and ${table.text} is distinct from ''`,
    ),
  ],
)
