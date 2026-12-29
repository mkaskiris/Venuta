import { and, asc, eq, gt, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import {
  type EventTx,
  isPublic,
  type LockedEvent,
  type RowOf,
  type TicketTypeValues,
  underEvent,
} from './event.repository.ts'
import { event, registration, ticketType } from './event.schema.ts'

const ticketTypeFields = {
  id: ticketType.id,
  name: ticketType.name,
  description: ticketType.description,
  priceCents: ticketType.priceCents,
  vatRateBp: ticketType.vatRateBp,
  capacity: ticketType.capacity,
  registeredCount: ticketType.registeredCount,
  look: ticketType.look,
  salesStartAt: ticketType.salesStartAt,
  salesEndAt: ticketType.salesEndAt,
  version: ticketType.version,
} as const

/** A Ticket Type as its Event's manage page shows it. */
export type TicketTypeRow = RowOf<typeof ticketTypeFields>

const firstCreatedFirst: SQL[] = [asc(ticketType.createdAt), asc(ticketType.id)]

/** The Org's Event with `shortCode`'s Ticket Types, first created first, each with when the Event ends; none when it has no such Event. */
export function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<{ row: TicketTypeRow; event: { endsAt: Date } }[]> {
  return db
    .select({ row: ticketTypeFields, event: { endsAt: event.endsAt } })
    .from(ticketType)
    .innerJoin(event, and(eq(event.id, ticketType.eventId), eq(event.organizationId, orgId)))
    .where(and(eq(ticketType.organizationId, orgId), eq(event.shortCode, shortCode)))
    .orderBy(...firstCreatedFirst)
}

const publishedFields = {
  id: ticketType.id,
  name: ticketType.name,
  description: ticketType.description,
  priceCents: ticketType.priceCents,
  capacity: ticketType.capacity,
  registeredCount: ticketType.registeredCount,
  look: ticketType.look,
  salesStartAt: ticketType.salesStartAt,
  salesEndAt: ticketType.salesEndAt,
} as const

/** A Ticket Type as the public Event page lists it. */
export type PublishedTicketTypeRow = RowOf<typeof publishedFields>

/** The Ticket Types of the Published or Cancelled Event with `shortCode`, in any Org, first created first. */
export function listOfPublished(db: Db, shortCode: string): Promise<PublishedTicketTypeRow[]> {
  return db
    .select(publishedFields)
    .from(ticketType)
    .innerJoin(
      event,
      and(eq(event.id, ticketType.eventId), eq(event.organizationId, ticketType.organizationId)),
    )
    .where(and(eq(event.shortCode, shortCode), isPublic))
    .orderBy(...firstCreatedFirst)
}

/** The Ticket Types of the Org's Draft with `shortCode` as its public page will list them. */
export function listOfDraft(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<PublishedTicketTypeRow[]> {
  return db
    .select(publishedFields)
    .from(ticketType)
    .innerJoin(event, and(eq(event.id, ticketType.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(ticketType.organizationId, orgId),
        eq(event.shortCode, shortCode),
        eq(event.status, 'draft'),
      ),
    )
    .orderBy(...firstCreatedFirst)
}

/** The look of each of the Event's Ticket Types. */
export async function listLooks(
  tx: EventTx,
  of: LockedEvent,
): Promise<(typeof ticketType.$inferSelect)['look'][]> {
  const rows = await tx
    .select({ look: ticketType.look })
    .from(ticketType)
    .where(underEvent(of, ticketType))
  return rows.map(({ look }) => look)
}

export async function insert(
  tx: EventTx,
  of: LockedEvent,
  values: TicketTypeValues & { id: string },
): Promise<TicketTypeRow> {
  const [inserted] = await tx
    .insert(ticketType)
    .values({ ...values, organizationId: of.organizationId, eventId: of.id })
    .returning(ticketTypeFields)
  if (!inserted) throw new Error(`Ticket Type ${values.id} was not inserted`)
  return inserted
}

const theTicketType = (of: LockedEvent, id: string): SQL | undefined =>
  and(underEvent(of, ticketType), eq(ticketType.id, id))

export async function update(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
  values: TicketTypeValues,
): Promise<TicketTypeRow | undefined> {
  const [updated] = await tx
    .update(ticketType)
    .set({ ...values, version: sql`${ticketType.version} + 1` })
    .where(and(theTicketType(of, id), eq(ticketType.version, version)))
    .returning(ticketTypeFields)
  return updated
}

export async function remove(tx: EventTx, of: LockedEvent, id: string): Promise<void> {
  await tx.delete(ticketType).where(theTicketType(of, id))
}

const own: Record<'orgId' | 'eventId' | 'id', SQL> = {
  orgId: qualified(ticketType, ticketType.organizationId),
  eventId: qualified(ticketType, ticketType.eventId),
  id: qualified(ticketType, ticketType.id),
}

/** Whether the Ticket Type ever had a Registration, cancelled ones too: they stay in the attendee list. */
const hasRegistrations: SQL<boolean> = sql<boolean>`exists (select 1 from ${registration}
  where ${registration.organizationId} = ${own.orgId}
    and ${registration.eventId} = ${own.eventId}
    and ${registration.ticketTypeId} = ${own.id})`

/** Whether the Ticket Type's Event has another one. */
const hasSibling: SQL<boolean> = (() => {
  const other = alias(ticketType, 'other')
  return sql<boolean>`exists (select 1 from ${ticketType} as ${other}
    where ${other.organizationId} = ${own.orgId}
      and ${other.eventId} = ${own.eventId}
      and ${other.id} <> ${own.id})`
})()

export async function findState(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<TicketTypeRow | undefined> {
  const [found] = await tx.select(ticketTypeFields).from(ticketType).where(theTicketType(of, id))
  return found
}

const removalFields = { hasRegistrations, hasSibling } as const

type RemovalState = RowOf<typeof removalFields>

export async function findRemovalState(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<RemovalState | undefined> {
  const [found] = await tx.select(removalFields).from(ticketType).where(theTicketType(of, id))
  return found
}

/** The price of the Org's Ticket Type `id` at its Event with `shortCode`, or undefined. Takes no lock. */
export async function findOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
): Promise<{ priceCents: number } | undefined> {
  const [found] = await db
    .select({ priceCents: ticketType.priceCents })
    .from(ticketType)
    .innerJoin(event, and(eq(event.id, ticketType.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(ticketType.organizationId, orgId),
        eq(ticketType.id, id),
        eq(event.shortCode, shortCode),
      ),
    )
  return found
}

/**
 * Whether a Ticket Type of the Org priced above 0 belongs to its Event with
 * `shortCode`, or to a Published Event of the Org that hasn't ended at `onSaleAt`.
 */
export async function hasPaid(
  db: Db,
  orgId: string,
  of: { shortCode: string } | { onSaleAt: Date },
): Promise<boolean> {
  const [found] = await db
    .select({ id: ticketType.id })
    .from(ticketType)
    .innerJoin(event, and(eq(event.id, ticketType.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(ticketType.organizationId, orgId),
        gt(ticketType.priceCents, 0),
        'shortCode' in of
          ? eq(event.shortCode, of.shortCode)
          : and(eq(event.status, 'published'), gt(event.endsAt, of.onSaleAt)),
      ),
    )
    .limit(1)
  return Boolean(found)
}
