import { and, asc, eq, gt, type SQL, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import {
  type EventRow,
  type EventTx,
  isPublic,
  type LockedEvent,
  type RowOf,
  type TicketTypeValues,
  underEvent,
} from './event.repository.ts'
import {
  event,
  registration,
  ticketType,
  ticketTypeDay,
  ticketTypeSession,
} from './event.schema.ts'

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

/** What a ticket admits to. `days` are the Event's day numbers, in order. */
export type Admission = (
  | { kind: 'event' }
  | { kind: 'days'; days: number[] }
  | { kind: 'sessions'; count: number }
) & { listed?: string[] }

export const admission: SQL<Admission> = sql<Admission>`(case ${qualified(ticketType, ticketType.admits)}
  when 'days' then jsonb_build_object('kind', 'days', 'days', array(
    select ${ticketTypeDay.day} from ${ticketTypeDay}
    where ${ticketTypeDay.organizationId} = ${own.orgId}
      and ${ticketTypeDay.eventId} = ${own.eventId}
      and ${ticketTypeDay.ticketTypeId} = ${own.id}
    order by ${ticketTypeDay.day}))
  when 'sessions' then jsonb_build_object('kind', 'sessions',
    'count', ${qualified(ticketType, ticketType.sessionCount)})
  else jsonb_build_object('kind', 'event') end
  || case ${qualified(ticketType, ticketType.sessionScope)}
  when 'listed' then jsonb_build_object('listed', array(
    select ${ticketTypeSession.sessionId} from ${ticketTypeSession}
    where ${ticketTypeSession.organizationId} = ${own.orgId}
      and ${ticketTypeSession.eventId} = ${own.eventId}
      and ${ticketTypeSession.ticketTypeId} = ${own.id}))
  else '{}'::jsonb end)`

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
  admits: admission,
  hasRegistrations,
  version: ticketType.version,
} as const

/** A Ticket Type as its Event's manage page shows it. */
export type TicketTypeRow = RowOf<typeof ticketTypeFields>

const firstCreatedFirst: SQL[] = [asc(ticketType.createdAt), asc(ticketType.id)]

/** The Org's Event with `shortCode`'s Ticket Types, first created first, each with its Event; none when it has no such Event. */
export function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<
  {
    row: TicketTypeRow
    event: Pick<
      EventRow,
      'id' | 'organizationId' | 'startsAt' | 'endsAt' | 'timeZone' | 'agendaPublishedAt'
    >
  }[]
> {
  return db
    .select({
      row: ticketTypeFields,
      event: {
        id: event.id,
        organizationId: event.organizationId,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        timeZone: event.timeZone,
        agendaPublishedAt: event.agendaPublishedAt,
      },
    })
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
  admits: admission,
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

type TicketTypeWrite = TicketTypeValues & { admits: Admission }

const admissionColumns = (
  admits: Admission,
): Pick<typeof ticketType.$inferInsert, 'admits' | 'sessionCount' | 'sessionScope'> => ({
  admits: admits.kind,
  sessionCount: admits.kind === 'sessions' ? admits.count : null,
  sessionScope: admits.listed ? 'listed' : 'any',
})

export async function insert(
  tx: EventTx,
  of: LockedEvent,
  { admits, ...values }: TicketTypeWrite & { id: string },
): Promise<TicketTypeRow> {
  await tx.insert(ticketType).values({
    ...values,
    ...admissionColumns(admits),
    organizationId: of.organizationId,
    eventId: of.id,
  })
  await insertAdmitted(tx, of, values.id, admits)
  const inserted = await findState(tx, of, values.id)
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
  { admits, ...values }: TicketTypeWrite,
): Promise<TicketTypeRow | undefined> {
  const updated = await tx
    .update(ticketType)
    .set({ ...values, ...admissionColumns(admits), version: sql`${ticketType.version} + 1` })
    .where(and(theTicketType(of, id), eq(ticketType.version, version)))
    .returning({ id: ticketType.id })
  if (!updated.length) return undefined
  await tx
    .delete(ticketTypeDay)
    .where(and(underEvent(of, ticketTypeDay), eq(ticketTypeDay.ticketTypeId, id)))
  await tx
    .delete(ticketTypeSession)
    .where(and(underEvent(of, ticketTypeSession), eq(ticketTypeSession.ticketTypeId, id)))
  await insertAdmitted(tx, of, id, admits)
  return findState(tx, of, id)
}

/** Its days, and the Sessions on its list. */
async function insertAdmitted(
  tx: EventTx,
  { organizationId, id: eventId }: LockedEvent,
  ticketTypeId: string,
  admits: Admission,
): Promise<void> {
  const key = { organizationId, eventId, ticketTypeId }
  if (admits.kind === 'days')
    await tx.insert(ticketTypeDay).values(admits.days.map((day) => ({ ...key, day })))
  if (admits.listed?.length)
    await tx
      .insert(ticketTypeSession)
      .values(admits.listed.map((sessionId) => ({ ...key, sessionId })))
}

export async function remove(tx: EventTx, of: LockedEvent, id: string): Promise<void> {
  await tx.delete(ticketType).where(theTicketType(of, id))
}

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
