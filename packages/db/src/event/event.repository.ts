import { and, desc, eq, lt, or, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import { event, ticketType } from './event.schema.ts'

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

type DetailColumn =
  | 'id'
  | 'title'
  | 'description'
  | 'startsAt'
  | 'endsAt'
  | 'timeZone'
  | 'status'
  | 'venueName'
  | 'venueAddress'
  | 'onlineUrl'
  | 'shortCode'

/** An Event as its manage page shows it, with its Ticket Type's capacity. */
export type EventDetails = Pick<typeof event.$inferSelect, DetailColumn> &
  Pick<typeof ticketType.$inferSelect, 'capacity'>

const detailFields: Pick<typeof event, DetailColumn> & Pick<typeof ticketType, 'capacity'> = {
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
  capacity: ticketType.capacity,
}

/** An Event as the Org's Event list shows it. */
export type ListedEvent = Pick<
  typeof event.$inferSelect,
  'id' | 'title' | 'startsAt' | 'endsAt' | 'timeZone' | 'status' | 'shortCode'
>

const listFields: Pick<typeof event, keyof ListedEvent> = {
  id: event.id,
  title: event.title,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  status: event.status,
  shortCode: event.shortCode,
}

/**
 * Inserts the Event and its one Ticket Type, holding `capacity`, in one
 * transaction. Returns false, inserting nothing, when another Event already
 * has `shortCode`.
 */
export function insertWithTicketType(
  db: Db,
  orgId: string,
  values: EventValues & { id: string; shortCode: string },
  ticket: TicketTypeValues & { id: string; capacity: number | null },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    // The only check across Orgs: short codes are unique globally (docs/adr/0004).
    const inserted = await tx
      .insert(event)
      .values({ ...values, organizationId: orgId })
      .onConflictDoNothing({ target: event.shortCode })
      .returning({ id: event.id })
    if (!inserted.length) return false
    await tx.insert(ticketType).values({ ...ticket, organizationId: orgId, eventId: values.id })
    return true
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
 * Changes the Org's Event with `shortCode` and its Ticket Type's capacity, in
 * one transaction. Returns false when the Org has no such Event.
 */
export function update(
  db: Db,
  orgId: string,
  shortCode: string,
  values: EventValues,
  capacity: number | null,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(event)
      .set(values)
      .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
      .returning({ id: event.id })
    if (!updated) return false
    await tx
      .update(ticketType)
      .set({ capacity })
      .where(and(eq(ticketType.organizationId, orgId), eq(ticketType.eventId, updated.id)))
    return true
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
