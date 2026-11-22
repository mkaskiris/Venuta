import { sql } from 'drizzle-orm'
import {
  char,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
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
    priceCents: integer('price_cents').notNull().default(0),
    /** The most Registrations it takes; null for no limit. */
    capacity: integer('capacity'),
    /**
     * Its active Registrations, kept by the same transaction that changes one,
     * so a guarded UPDATE can hold capacity under concurrency (docs/adr/0005).
     */
    registeredCount: integer('registered_count').notNull().default(0),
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
  ],
)

/**
 * A Person's place at an Event, on one of its Ticket Types. Registering again
 * after a cancel adds a row, so a Person has at most one active row per Event.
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
    personId: text('person_id')
      .notNull()
      .references(() => person.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['active', 'cancelled'] })
      .notNull()
      .default('active'),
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
    // Active rows only: a cancelled Registration stays in the attendee list.
    uniqueIndex('registration_event_id_person_id_active_unique')
      .on(table.eventId, table.personId)
      .where(sql`${table.status} = 'active'`),
    index('registration_event_id_created_at_idx').on(
      table.eventId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    index('registration_person_id_idx').on(table.personId),
    check('registration_status', sql`${table.status} in ('active', 'cancelled')`),
    check(
      'registration_cancelled_at',
      sql`(${table.status} = 'cancelled') = (${table.cancelledAt} is not null)`,
    ),
  ],
)
