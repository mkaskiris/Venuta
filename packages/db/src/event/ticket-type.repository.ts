import { and, asc, eq, gt, lte, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import {
  hasRoom,
  isEditable,
  isPublic,
  type RowOf,
  type TicketTypeValues,
} from './event.repository.ts'
import { event, registration, ticketType } from './event.schema.ts'

const ticketTypeFields = {
  id: ticketType.id,
  name: ticketType.name,
  priceCents: ticketType.priceCents,
  vatRateBp: ticketType.vatRateBp,
  capacity: ticketType.capacity,
  registeredCount: ticketType.registeredCount,
  version: ticketType.version,
} as const

/** A Ticket Type as its Event's manage page shows it. */
export type TicketTypeRow = RowOf<typeof ticketTypeFields>

const firstCreatedFirst: SQL[] = [asc(ticketType.createdAt), asc(ticketType.id)]

/** The Org's Event with `shortCode`'s Ticket Types, first created first; none when it has no such Event. */
export function listOfEvent(db: Db, orgId: string, shortCode: string): Promise<TicketTypeRow[]> {
  return db
    .select(ticketTypeFields)
    .from(ticketType)
    .innerJoin(event, and(eq(event.id, ticketType.eventId), eq(event.organizationId, orgId)))
    .where(and(eq(ticketType.organizationId, orgId), eq(event.shortCode, shortCode)))
    .orderBy(...firstCreatedFirst)
}

const publishedFields = {
  id: ticketType.id,
  name: ticketType.name,
  priceCents: ticketType.priceCents,
  soldOut: sql<boolean>`not ${hasRoom}`,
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

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * Locks the Org's Event with `shortCode` until the transaction ends, so its
 * status and end, and its Registrations, hold still while its Ticket Types
 * change (docs/adr/0005). Undefined when the Org has no such Event or it
 * takes no edits at `now`.
 */
async function lockEditableEvent(
  tx: Tx,
  orgId: string,
  shortCode: string,
  now: Date,
): Promise<string | undefined> {
  const [held] = await tx
    .select({ id: event.id, editable: sql<boolean>`coalesce(${isEditable(now)}, false)` })
    .from(event)
    .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
    .for('update')
  return held?.editable ? held.id : undefined
}

/**
 * Adds a Ticket Type to the Org's Event with `shortCode`. Undefined, adding
 * nothing, when the Org has no such Event or it takes no edits at `now`.
 */
export function insert(
  db: Db,
  orgId: string,
  shortCode: string,
  values: TicketTypeValues & { id: string },
  now: Date,
): Promise<TicketTypeRow | undefined> {
  return db.transaction(async (tx) => {
    const eventId = await lockEditableEvent(tx, orgId, shortCode, now)
    if (!eventId) return undefined
    const [inserted] = await tx
      .insert(ticketType)
      .values({ ...values, organizationId: orgId, eventId })
      .returning(ticketTypeFields)
    return inserted
  })
}

/**
 * Changes the Org's Ticket Type `id` at its Event with `shortCode`, if it is
 * still at `version` and its capacity stays at or above its registered count.
 * Undefined, changing nothing, when there is no such Ticket Type, either check
 * fails, or the Event takes no edits at `now`.
 */
export function update(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  values: TicketTypeValues,
  now: Date,
): Promise<TicketTypeRow | undefined> {
  return db.transaction(async (tx) => {
    const eventId = await lockEditableEvent(tx, orgId, shortCode, now)
    if (!eventId) return undefined
    const [updated] = await tx
      .update(ticketType)
      .set({ ...values, version: sql`${ticketType.version} + 1` })
      .where(
        and(
          eq(ticketType.organizationId, orgId),
          eq(ticketType.eventId, eventId),
          eq(ticketType.id, id),
          eq(ticketType.version, version),
          values.capacity === null || values.capacity === undefined
            ? undefined
            : lte(ticketType.registeredCount, values.capacity),
        ),
      )
      .returning(ticketTypeFields)
    return updated
  })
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

/**
 * Deletes the Org's Ticket Type `id` at its Event with `shortCode`, if it has
 * never had a Registration and the Event keeps another. Returns whether it
 * did; false, changing nothing, also when the Event takes no edits at `now`.
 */
export function remove(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  now: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const eventId = await lockEditableEvent(tx, orgId, shortCode, now)
    if (!eventId) return false
    const deleted = await tx
      .delete(ticketType)
      .where(
        and(
          eq(ticketType.organizationId, orgId),
          eq(ticketType.eventId, eventId),
          eq(ticketType.id, id),
          eq(ticketType.registeredCount, 0),
          sql`not ${hasRegistrations}`,
          hasSibling,
        ),
      )
      .returning({ id: ticketType.id })
    return deleted.length > 0
  })
}

const stateFields = {
  version: ticketType.version,
  priceCents: ticketType.priceCents,
  hasRegistrations,
} as const

/** A Ticket Type as a refused write reads it, to say why. */
export type TicketTypeState = RowOf<typeof stateFields>

/**
 * The Org's Ticket Type `id` at its Event with `shortCode`, as its writes
 * check it, or undefined. Read after a guarded write refused, to say why.
 */
export async function findState(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
): Promise<TicketTypeState | undefined> {
  const [found] = await db
    .select(stateFields)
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

/** Whether a Published Event of the Org that hasn't ended at `now` has a Ticket Type priced above 0. */
export async function hasPaidOnSale(db: Db, orgId: string, now: Date): Promise<boolean> {
  const [found] = await db
    .select({ id: ticketType.id })
    .from(ticketType)
    .innerJoin(event, and(eq(event.id, ticketType.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(ticketType.organizationId, orgId),
        gt(ticketType.priceCents, 0),
        eq(event.status, 'published'),
        gt(event.endsAt, now),
      ),
    )
    .limit(1)
  return Boolean(found)
}

/** Whether the Org's Event with `shortCode` has a Ticket Type priced above 0. */
export async function hasPaid(db: Db, orgId: string, shortCode: string): Promise<boolean> {
  const [found] = await db
    .select({ id: ticketType.id })
    .from(ticketType)
    .innerJoin(event, and(eq(event.id, ticketType.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(ticketType.organizationId, orgId),
        eq(event.shortCode, shortCode),
        gt(ticketType.priceCents, 0),
      ),
    )
    .limit(1)
  return Boolean(found)
}
