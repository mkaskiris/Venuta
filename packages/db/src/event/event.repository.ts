import {
  and,
  type Column,
  desc,
  eq,
  type GetColumnData,
  gt,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import { event, registration, ticketType } from './event.schema.ts'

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
>

/** The Ticket Type every new Event gets. */
export type TicketTypeValues = Pick<typeof ticketType.$inferInsert, 'name' | 'priceCents'>

/** The row a selection of columns and SQL expressions reads as. */
export type RowOf<TFields extends Record<string, Column | SQL>> = {
  [K in keyof TFields]: TFields[K] extends Column
    ? GetColumnData<TFields[K]>
    : TFields[K] extends SQL<infer T>
      ? T
      : never
}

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
  version: event.version,
} as const

const detailFields = {
  ...eventDetailFields,
  capacity: ticketType.capacity,
  registeredCount: ticketType.registeredCount,
} as const

/** An Event as its manage page shows it, with its Ticket Type's capacity and active Registrations. */
export type EventDetails = RowOf<typeof detailFields>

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
  organizationId: event.organizationId,
  // Qualified by hand: a one-table select leaves `id` bare, which would name ticket_type's.
  soldOut: sql<boolean>`not exists (select 1 from ${ticketType}
    where ${ticketType.eventId} = ${event}.${sql.identifier(event.id.name)}
      and (${ticketType.capacity} is null or ${ticketType.registeredCount} < ${ticketType.capacity}))`,
} as const

/** A Published or Cancelled Event as anyone may see it, with the id of the Org that runs it. */
export type PublishedEventRow = RowOf<typeof publishedFields>

/**
 * Inserts the Event and its one Ticket Type, holding `capacity`, in one
 * transaction. Returns undefined, inserting nothing, when another Event
 * already has `shortCode`.
 */
export function insertWithTicketType(
  db: Db,
  orgId: string,
  values: EventValues & { id: string; shortCode: string },
  ticket: TicketTypeValues & { id: string; capacity: number | null },
): Promise<EventDetails | undefined> {
  return db.transaction(async (tx) => {
    // The only check across Orgs: short codes are unique globally (docs/adr/0004).
    const [inserted] = await tx
      .insert(event)
      .values({ ...values, organizationId: orgId })
      .onConflictDoNothing({ target: event.shortCode })
      .returning(eventDetailFields)
    if (!inserted) return undefined
    await tx.insert(ticketType).values({ ...ticket, organizationId: orgId, eventId: values.id })
    return { ...inserted, capacity: ticket.capacity, registeredCount: 0 }
  })
}

/** The Org's Event with `shortCode`, with its Ticket Type's capacity, or undefined. */
export async function findByShortCode(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<EventDetails | undefined> {
  const [row] = await db
    .select(detailFields)
    .from(event)
    .innerJoin(
      ticketType,
      and(eq(ticketType.eventId, event.id), eq(ticketType.organizationId, orgId)),
    )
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
      .from(ticketType)
      .where(
        and(
          scope,
          eq(event.version, version),
          eq(event.status, from),
          to === 'published' ? gt(event.endsAt, now) : undefined,
          eq(ticketType.eventId, event.id),
          eq(ticketType.organizationId, orgId),
          // Inside the subquery, ticket_type is the subquery's own, not the one joined above.
          sql`not exists (select 1 from ${ticketType}
            where ${ticketType.eventId} = ${event.id} and ${ticketType.registeredCount} > 0)`,
        ),
      )
      .returning(detailFields)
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
      .from(ticketType)
      .where(
        and(
          scope,
          eq(event.version, version),
          eq(event.status, 'published'),
          gt(event.startsAt, sql`now()`),
          eq(ticketType.eventId, event.id),
          eq(ticketType.organizationId, orgId),
        ),
      )
      .returning(detailFields)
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
 * Changes the Org's Event with `shortCode` and its Ticket Type's capacity, in
 * one transaction, if it is still at `version`. Returns its times and location
 * from `before` the change, the Event `after` it and the Persons with an active
 * Registration for it, or undefined, changing nothing, when the Org has no such
 * Event, it changed since `version`, it is Cancelled, or it is Published and
 * ended by `now`.
 */
export function update(
  db: Db,
  orgId: string,
  shortCode: string,
  version: number,
  values: EventValues,
  capacity: number | null,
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
          ne(event.status, 'cancelled'),
          or(eq(event.status, 'draft'), gt(event.endsAt, now)),
        ),
      )
      .returning(eventDetailFields)
    if (!updated) return undefined
    const [ticket] = await tx
      .update(ticketType)
      .set({ capacity })
      .where(and(eq(ticketType.organizationId, orgId), eq(ticketType.eventId, updated.id)))
      .returning({ registeredCount: ticketType.registeredCount })
    if (!ticket) throw new Error(`Event ${updated.id} has no Ticket Type`)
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
      after: { ...updated, capacity, registeredCount: ticket.registeredCount },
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
