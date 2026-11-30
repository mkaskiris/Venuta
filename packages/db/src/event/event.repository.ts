import {
  and,
  type Column,
  desc,
  eq,
  type GetColumnData,
  gt,
  lt,
  ne,
  not,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import { event, order, registration, ticketType } from './event.schema.ts'

/** What an owner or admin sets on an Event, as stored. */
export type EventValues = Pick<
  typeof event.$inferInsert,
  | 'title'
  | 'description'
  | 'startsAt'
  | 'endsAt'
  | 'timeZone'
  | 'venueName'
  | 'venueAddress'
  | 'onlineUrl'
  | 'currency'
>

/** An edit's values: the same, but a missing currency keeps the stored one. */
export type EventChanges = Omit<EventValues, 'currency'> & { currency?: string | undefined }

/** What an owner or admin sets on a Ticket Type, as stored. */
export type TicketTypeValues = Pick<
  typeof ticketType.$inferInsert,
  'name' | 'priceCents' | 'vatRateBp' | 'capacity'
>

/** The row a selection of columns and SQL expressions reads as. */
export type RowOf<TFields extends Record<string, Column | SQL>> = {
  [K in keyof TFields]: TFields[K] extends Column
    ? GetColumnData<TFields[K]>
    : TFields[K] extends SQL<infer T>
      ? T
      : never
}

const eventColumn = (column: Column): SQL => qualified(event, column)

/** Whether a Ticket Type has a place left: no limit, or fewer Registrations than capacity. */
export const hasRoom: SQL = sql`(${ticketType.capacity} is null
  or ${ticketType.registeredCount} < ${ticketType.capacity})`

/** The Event's Ticket Types, as a subquery's FROM and WHERE. */
const itsTicketTypes: SQL = sql`${ticketType} where ${ticketType.eventId} = ${eventColumn(event.id)}
  and ${ticketType.organizationId} = ${eventColumn(event.organizationId)}`

/** Whether any Order was made for the Event, which fixes its currency. */
const hasOrders: SQL<boolean> = sql<boolean>`exists (select 1 from ${order}
  where ${order.eventId} = ${eventColumn(event.id)}
    and ${order.organizationId} = ${eventColumn(event.organizationId)})`

const eventDetailFields = {
  id: event.id,
  title: event.title,
  description: event.description,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  status: event.status,
  venueName: event.venueName,
  venueAddress: event.venueAddress,
  onlineUrl: event.onlineUrl,
  shortCode: event.shortCode,
  currency: event.currency,
  version: event.version,
  /** Its Ticket Types' active Registrations. */
  registeredCount: sql<number>`(select coalesce(sum(${ticketType.registeredCount}), 0)::int
    from ${itsTicketTypes})`,
  /** Its Ticket Types' capacities added up; null when any has no limit. */
  capacity: sql<number | null>`(select case when bool_or(${ticketType.capacity} is null) then null
    else sum(${ticketType.capacity})::int end from ${itsTicketTypes})`,
  hasOrders,
} as const

/** An Event as its manage page shows it, with its Ticket Types' capacity and active Registrations. */
export type EventDetails = RowOf<typeof eventDetailFields>

/** Whether the Event takes edits at `now`: it isn't Cancelled, and if Published it hasn't ended. */
export function isEditable(now: Date): SQL | undefined {
  return and(ne(event.status, 'cancelled'), or(eq(event.status, 'draft'), gt(event.endsAt, now)))
}

const listFields = {
  id: event.id,
  title: event.title,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  status: event.status,
  shortCode: event.shortCode,
} as const

/** An Event as the Org's Event list shows it. */
export type ListedEvent = RowOf<typeof listFields>

/** Anyone may see a Published or Cancelled Event; only Members see a Draft. */
export const isPublic: SQL = ne(event.status, 'draft')

// No online_url: the public page never reads the join link.
const publishedFields = {
  title: event.title,
  description: event.description,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  venueName: event.venueName,
  venueAddress: event.venueAddress,
  shortCode: event.shortCode,
  status: event.status,
  currency: event.currency,
  organizationId: event.organizationId,
  soldOut: sql<boolean>`not exists (select 1 from ${itsTicketTypes} and ${hasRoom})`,
} as const

/** A Published or Cancelled Event as anyone may see it, with the id of the Org that runs it. */
export type PublishedEventRow = RowOf<typeof publishedFields>

/**
 * Inserts the Event and its first Ticket Type in one transaction. Returns
 * undefined, inserting nothing, when another Event already has `shortCode`.
 */
export function insertWithTicketType(
  db: Db,
  orgId: string,
  values: EventValues & { id: string; shortCode: string },
  ticket: TicketTypeValues & { id: string },
): Promise<EventDetails | undefined> {
  return db.transaction(async (tx) => {
    // The only check across Orgs: short codes are unique globally (docs/adr/0004).
    const [inserted] = await tx
      .insert(event)
      .values({ ...values, organizationId: orgId })
      .onConflictDoNothing({ target: event.shortCode })
      .returning({ id: event.id })
    if (!inserted) return undefined
    await tx.insert(ticketType).values({ ...ticket, organizationId: orgId, eventId: values.id })
    const [created] = await tx
      .select(eventDetailFields)
      .from(event)
      .where(and(eq(event.organizationId, orgId), eq(event.id, inserted.id)))
    return created
  })
}

/** The Org's Event with `shortCode`, or undefined. */
export async function findByShortCode(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<EventDetails | undefined> {
  const [row] = await db
    .select(eventDetailFields)
    .from(event)
    .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
  return row
}

/**
 * The Published or Cancelled Event with `shortCode`, in any Org, or undefined.
 * A public read: it filters out Drafts itself, so no Draft ever leaves it.
 */
export async function findPublishedByShortCode(
  db: Db,
  shortCode: string,
): Promise<PublishedEventRow | undefined> {
  const [row] = await db
    .select(publishedFields)
    .from(event)
    .where(and(eq(event.shortCode, shortCode), isPublic))
  return row
}

/**
 * Moves the Org's Event with `shortCode` from status `from` to `to`, if it is
 * still at `version`, nobody is registered for it and, when publishing, it
 * hasn't ended by `now`. Returns undefined when the Org has no such Event, it
 * changed since `version`, it is no longer in `from`, it has Registrations or
 * it would be Published after its end.
 */
export function updateStatus(
  db: Db,
  orgId: string,
  shortCode: string,
  version: number,
  from: EventDetails['status'],
  to: EventDetails['status'],
  now: Date,
): Promise<EventDetails | undefined> {
  return db.transaction(async (tx) => {
    const scope = and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode))
    // Waits out a register or cancel holding the Event, so the next statement counts committed Registrations (docs/adr/0005).
    await tx.select({ id: event.id }).from(event).where(scope).for('update')
    const [updated] = await tx
      .update(event)
      .set({ status: to })
      .where(
        and(
          scope,
          eq(event.version, version),
          eq(event.status, from),
          to === 'published' ? gt(event.endsAt, now) : undefined,
          sql`not exists (select 1 from ${itsTicketTypes} and ${ticketType.registeredCount} > 0)`,
        ),
      )
      .returning(eventDetailFields)
    return updated
  })
}

/**
 * Cancels the Org's Published Event with `shortCode` as `cancelledBy`, if it
 * is still at `version` and hasn't started, with every active Registration
 * for it, so its registered count stays the number of active Registrations,
 * in one transaction. Returns the Event and the
 * Persons whose Registrations it cancelled, or undefined, changing nothing,
 * when the Org has no such Event, it changed since `version`, it isn't
 * Published or it has started.
 */
export function cancel(
  db: Db,
  orgId: string,
  shortCode: string,
  version: number,
  cancelledBy: string,
): Promise<{ event: EventDetails; personIds: string[] } | undefined> {
  return db.transaction(async (tx) => {
    const scope = and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode))
    // Waits out a register or cancel holding the Event, so every committed Registration is cancelled below (docs/adr/0005).
    await tx.select({ id: event.id }).from(event).where(scope).for('update')
    const [cancelled] = await tx
      .update(event)
      .set({ status: 'cancelled' })
      .where(
        and(
          scope,
          eq(event.version, version),
          eq(event.status, 'published'),
          gt(event.startsAt, sql`now()`),
        ),
      )
      .returning(eventDetailFields)
    if (!cancelled) return undefined
    const attendees = await tx
      .update(registration)
      .set({ status: 'cancelled', cancelledAt: sql`now()`, cancelledBy })
      .where(
        and(
          eq(registration.organizationId, orgId),
          eq(registration.eventId, cancelled.id),
          eq(registration.status, 'active'),
        ),
      )
      .returning({ personId: registration.personId })
    await tx
      .update(ticketType)
      .set({ registeredCount: 0 })
      .where(and(eq(ticketType.organizationId, orgId), eq(ticketType.eventId, cancelled.id)))
    return {
      event: { ...cancelled, registeredCount: 0 },
      personIds: attendees.map((attendee) => attendee.personId),
    }
  })
}

const placeFields = {
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  venueName: event.venueName,
  venueAddress: event.venueAddress,
  onlineUrl: event.onlineUrl,
} as const

/** When and where an Event happens, as stored. */
export type EventPlaceRow = RowOf<typeof placeFields>

/**
 * Changes the Org's Event with `shortCode`, if it is still at `version`.
 * Returns its times and location from `before` the change, the Event `after`
 * it and the Persons with an active Registration for it, or undefined,
 * changing nothing, when the Org has no such Event, it changed since
 * `version`, it is Cancelled, it is Published and ended by `now`, or its
 * currency would change after an Order was made for it.
 */
export function update(
  db: Db,
  orgId: string,
  shortCode: string,
  version: number,
  values: EventChanges,
  now: Date,
): Promise<{ before: EventPlaceRow; after: EventDetails; personIds: string[] } | undefined> {
  return db.transaction(async (tx) => {
    const scope = and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode))
    // Held to commit, so `before` is the row the update below changes and no Registration
    // starts or ends before `personIds` is read (docs/adr/0005).
    const [before] = await tx.select(placeFields).from(event).where(scope).for('update')
    if (!before) return undefined
    const [updated] = await tx
      .update(event)
      .set(values)
      .where(
        and(
          scope,
          eq(event.version, version),
          isEditable(now),
          values.currency === undefined
            ? undefined
            : or(eq(event.currency, values.currency), not(hasOrders)),
        ),
      )
      .returning(eventDetailFields)
    if (!updated) return undefined
    const attendees = await tx
      .select({ personId: registration.personId })
      .from(registration)
      .where(
        and(
          eq(registration.organizationId, orgId),
          eq(registration.eventId, updated.id),
          eq(registration.status, 'active'),
        ),
      )
    return {
      before,
      after: updated,
      personIds: attendees.map((attendee) => attendee.personId),
    }
  })
}

/**
 * Rows after the Event `cursor` in latest-start-first order, among the rows
 * `scope` allows. A cursor outside the scope matches nothing, so it ends the
 * list instead of reaching into another Org's rows.
 */
function after(cursor: string | undefined, scope: SQL | undefined): SQL | undefined {
  if (!cursor) return undefined
  const at = sql`(select ${event.startsAt} from ${event} where ${and(eq(event.id, cursor), scope)})`
  return or(lt(event.startsAt, at), and(eq(event.startsAt, at), lt(event.id, cursor)))
}

/** The Org's Events, latest start first. */
export async function listForOrg(
  db: Db,
  orgId: string,
  { cursor, limit }: PageRequest,
): Promise<Page<ListedEvent>> {
  const scope = eq(event.organizationId, orgId)
  const rows = await db
    .select(listFields)
    .from(event)
    .where(and(scope, after(cursor, scope)))
    .orderBy(desc(event.startsAt), desc(event.id))
    .limit(limit + 1)
  return toPage(rows, limit)
}
