import {
  and,
  asc,
  type Column,
  eq,
  type GetColumnData,
  gt,
  inArray,
  ne,
  type SQL,
  sql,
} from 'drizzle-orm'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, pageOrder, toPage } from '../paging.ts'
import { event, order, registration, ticketType } from './event.schema.ts'

/** What an owner or admin sets on an Event, as stored. */
export type EventValues = Pick<
  typeof event.$inferInsert,
  | 'title'
  | 'category'
  | 'description'
  | 'startsAt'
  | 'endsAt'
  | 'timeZone'
  | 'venueName'
  | 'venueAddress'
  | 'onlineUrl'
  | 'currency'
  | 'namedTickets'
>

/** What an owner or admin sets on a Ticket Type, as stored. */
export type TicketTypeValues = Pick<
  typeof ticketType.$inferInsert,
  'name' | 'description' | 'priceCents' | 'vatRateBp' | 'capacity' | 'look'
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
const hasRoom: SQL = sql`(${ticketType.capacity} is null
  or ${ticketType.registeredCount} < ${ticketType.capacity})`

/** The Event's Ticket Types, as a subquery's FROM and WHERE. */
const itsTicketTypes: SQL = sql`${ticketType} where ${ticketType.eventId} = ${eventColumn(event.id)}
  and ${ticketType.organizationId} = ${eventColumn(event.organizationId)}`

/** Whether any Order was made for the Event, which fixes its currency. */
const hasOrders: SQL<boolean> = sql<boolean>`exists (select 1 from ${order}
  where ${order.eventId} = ${eventColumn(event.id)}
    and ${order.organizationId} = ${eventColumn(event.organizationId)})`

/** Whether any Order for the Event was paid: a priced one completed when its payment succeeded. */
const hasPaidOrders: SQL<boolean> = sql<boolean>`exists (select 1 from ${order}
  where ${order.eventId} = ${eventColumn(event.id)}
    and ${order.organizationId} = ${eventColumn(event.organizationId)}
    and ${order.totalCents} > 0 and ${order.status} = 'completed')`

const placeFields = {
  /** Its Ticket Types' pending and active Registrations. */
  registeredCount: sql<number>`(select coalesce(sum(${ticketType.registeredCount}), 0)::int
    from ${itsTicketTypes})`,
  /** Its Ticket Types' capacities added up; null when any has no limit. */
  capacity: sql<number | null>`(select case when bool_or(${ticketType.capacity} is null) then null
    else sum(${ticketType.capacity})::int end from ${itsTicketTypes})`,
} as const

const eventDetailFields = {
  id: event.id,
  title: event.title,
  coverKey: event.coverKey,
  bannerKey: event.bannerKey,
  category: event.category,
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
  namedTickets: event.namedTickets,
  agendaPublishedAt: event.agendaPublishedAt,
  detailsCloseDaysBefore: event.detailsCloseDaysBefore,
  version: event.version,
  ...placeFields,
  hasOrders,
  hasPaidOrders,
  /** Its active tickets that have been checked in. */
  checkedInCount: sql<number>`(select count(*)::int from ${registration}
    where ${registration.eventId} = ${eventColumn(event.id)}
      and ${registration.organizationId} = ${eventColumn(event.organizationId)}
      and ${registration.status} = 'active' and ${registration.checkedInAt} is not null)`,
} as const

/** An Event as its manage page shows it, with its Ticket Types' capacity and registered count. */
export type EventDetails = RowOf<typeof eventDetailFields>

const listFields = {
  id: event.id,
  title: event.title,
  coverKey: event.coverKey,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  status: event.status,
  shortCode: event.shortCode,
} as const

/** An Event as the Org's Event list shows it. */
export type ListedEvent = RowOf<typeof listFields>

const upcomingFields = {
  organizationId: event.organizationId,
  title: event.title,
  startsAt: event.startsAt,
  timeZone: event.timeZone,
  status: event.status,
  shortCode: event.shortCode,
  /** Its first Ticket Type's. */
  look: sql<typeof ticketType.$inferSelect.look>`(select ${ticketType.look} from ${itsTicketTypes}
    order by ${ticketType.createdAt}, ${ticketType.id} limit 1)`,
  ...placeFields,
} as const

/** Anyone may see a Published or Cancelled Event; only Members see a Draft. */
export const isPublic: SQL = ne(event.status, 'draft')

// No online_url: the public page never reads the join link.
const publishedFields = {
  title: event.title,
  coverKey: event.coverKey,
  bannerKey: event.bannerKey,
  category: event.category,
  description: event.description,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  venueName: event.venueName,
  venueAddress: event.venueAddress,
  shortCode: event.shortCode,
  status: event.status,
  currency: event.currency,
  namedTickets: event.namedTickets,
  detailsCloseDaysBefore: event.detailsCloseDaysBefore,
  organizationId: event.organizationId,
  soldOut: sql<boolean>`not exists (select 1 from ${itsTicketTypes} and ${hasRoom})`,
} as const

/** An Event as its public page shows it, with the id of the Org that runs it. */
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

/** The Org's Draft with `shortCode` as its public page will show it, or undefined. */
export async function findDraftByShortCode(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<PublishedEventRow | undefined> {
  const [row] = await db
    .select(publishedFields)
    .from(event)
    .where(
      and(
        eq(event.organizationId, orgId),
        eq(event.shortCode, shortCode),
        eq(event.status, 'draft'),
      ),
    )
  return row
}

export type EventTx = Parameters<Parameters<Db['transaction']>[0]>[0]

export type EventRow = typeof event.$inferSelect

export type EventSetting =
  | Pick<EventRow, 'agendaPublishedAt'>
  | Pick<EventRow, 'detailsCloseDaysBefore'>

declare const locked: unique symbol

/** An Event locked until its transaction ends. Only `withLockedEvent` makes one. */
export type LockedEvent = EventRow & { readonly [locked]: true }

/**
 * Runs `decide` in one transaction that first locks the Event (docs/adr/0005). A public key
 * finds only Published or Cancelled Events. Undefined when there is no such Event.
 */
export function withLockedEvent<T>(
  db: Db,
  key: { orgId: string; shortCode: string } | { publicShortCode: string },
  decide: (tx: EventTx, event: LockedEvent) => Promise<T>,
): Promise<T | undefined> {
  return db.transaction(async (tx) => {
    // Only the Event's own columns: after waiting on the lock, Postgres would
    // read any joined row as it was before the wait (docs/adr/0005).
    const [found] = await tx
      .select()
      .from(event)
      .where(
        'orgId' in key
          ? and(eq(event.organizationId, key.orgId), eq(event.shortCode, key.shortCode))
          : and(eq(event.shortCode, key.publicShortCode), isPublic),
      )
      .for('no key update')
    return found && decide(tx, found as LockedEvent)
  })
}

/** The rows of `table` under the locked Event, within its Org. */
export function underEvent(
  of: LockedEvent,
  table: { organizationId: Column; eventId: Column },
): SQL | undefined {
  return and(eq(table.organizationId, of.organizationId), eq(table.eventId, of.id))
}

const theEvent = (of: LockedEvent): SQL | undefined =>
  underEvent(of, { organizationId: event.organizationId, eventId: event.id })

/** Whether any Order was made for the Event, which fixes its currency. */
export async function hasOrder(tx: EventTx, of: LockedEvent): Promise<boolean> {
  const [found] = await tx.select({ hasOrders }).from(event).where(theEvent(of))
  return Boolean(found?.hasOrders)
}

/** Whether anyone holds a place: a pending Registration counts as registered. */
export async function hasRegistrations(tx: EventTx, of: LockedEvent): Promise<boolean> {
  const [found] = await tx
    .select({ id: ticketType.id })
    .from(ticketType)
    .where(and(underEvent(of, ticketType), gt(ticketType.registeredCount, 0)))
    .limit(1)
  return Boolean(found)
}

export async function updateStatus(
  tx: EventTx,
  of: LockedEvent,
  version: number,
  to: EventDetails['status'],
): Promise<EventDetails | undefined> {
  const [updated] = await tx
    .update(event)
    .set({ status: to })
    .where(and(theEvent(of), eq(event.version, version)))
    .returning(eventDetailFields)
  return updated
}

/**
 * Cancels the Event at `version` with its pending Orders and its pending and active
 * Registrations, zeroing its registered counts.
 */
export async function cancel(
  tx: EventTx,
  of: LockedEvent,
  version: number,
  cancelledBy: string,
): Promise<EventDetails | undefined> {
  const [cancelled] = await tx
    .update(event)
    .set({ status: 'cancelled' })
    .where(and(theEvent(of), eq(event.version, version)))
    .returning(eventDetailFields)
  if (!cancelled) return undefined
  await tx
    .update(order)
    .set({ status: 'cancelled' })
    .where(and(underEvent(of, order), eq(order.status, 'pending')))
  // Pending ones too, as their places are counted; a later payment for one leaves it cancelled.
  await tx
    .update(registration)
    .set({ status: 'cancelled', cancelledAt: sql`now()`, cancelledBy })
    .where(and(underEvent(of, registration), ne(registration.status, 'cancelled')))
  await tx.update(ticketType).set({ registeredCount: 0 }).where(underEvent(of, ticketType))
  return { ...cancelled, registeredCount: 0, checkedInCount: 0 }
}

export async function update(
  tx: EventTx,
  of: LockedEvent,
  version: number,
  values: EventValues | EventSetting,
): Promise<EventDetails | undefined> {
  const [updated] = await tx
    .update(event)
    .set(values)
    .where(and(theEvent(of), eq(event.version, version)))
    .returning(eventDetailFields)
  return updated
}

/** Sets the image key in `column`, or clears it when null. */
export async function updateImageKey(
  tx: EventTx,
  of: LockedEvent,
  version: number,
  column: 'coverKey' | 'bannerKey',
  key: string | null,
): Promise<{ version: number } | undefined> {
  const [updated] = await tx
    .update(event)
    .set({ [column]: key })
    .where(and(theEvent(of), eq(event.version, version)))
    .returning({ version: event.version })
  return updated
}

/** The Org's Events, latest start first. */
export async function listForOrg(
  db: Db,
  orgId: string,
  { cursor, limit }: PageRequest,
): Promise<Page<ListedEvent>> {
  const { sortValue, after, orderBy } = pageOrder(event.startsAt, event.id, 'desc')
  const rows = await db
    .select({ ...listFields, sortValue })
    .from(event)
    .where(and(eq(event.organizationId, orgId), after(cursor)))
    .orderBy(...orderBy)
    .limit(limit + 1)
  return toPage(rows, limit)
}

/**
 * The `limit` soonest Drafts and Published Events of the Orgs `orgIds` that haven't ended.
 * `orgIds` must be the reader's own memberships, never the client's input.
 */
export function listUpcomingForOrgs(
  db: Db,
  orgIds: string[],
  limit: number,
): Promise<RowOf<typeof upcomingFields>[]> {
  return db
    .select(upcomingFields)
    .from(event)
    .where(
      and(
        inArray(event.organizationId, orgIds),
        ne(event.status, 'cancelled'),
        gt(event.endsAt, sql`now()`),
      ),
    )
    .orderBy(asc(event.startsAt), asc(event.id))
    .limit(limit)
}
