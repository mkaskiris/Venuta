import { and, eq, inArray, isNotNull, or } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type EventTx, type LockedEvent, type RowOf, underEvent } from './event.repository.ts'
import { agendaSession, event, order, registration, sessionPlace } from './event.schema.ts'
import { joinItsEvent, joinItsOrder } from './registration.repository.ts'
import { placeFields, toMinute } from './session.repository.ts'

/** A place: the Registration that has it, and the Session it is in. */
type Place = Pick<typeof sessionPlace.$inferSelect, 'registrationId' | 'sessionId'>

const timeFields = {
  id: agendaSession.id,
  day: agendaSession.day,
  startsAt: toMinute(agendaSession.startsAt),
  endsAt: toMinute(agendaSession.endsAt),
} as const

const roomFields = { ...timeFields, ...placeFields } as const

/** The locked Event's Sessions, each with its limit and how many have a place, in no order. */
export function listSessions(tx: EventTx, of: LockedEvent): Promise<RowOf<typeof roomFields>[]> {
  return tx.select(roomFields).from(agendaSession).where(underEvent(of, agendaSession))
}

/** The places of the locked Event's Registrations `registrationIds`, cancelled ones too. */
export async function listOf(
  tx: EventTx,
  of: LockedEvent,
  registrationIds: string[],
): Promise<Place[]> {
  if (!registrationIds.length) return []
  return tx
    .select({ registrationId: sessionPlace.registrationId, sessionId: sessionPlace.sessionId })
    .from(sessionPlace)
    .where(and(underEvent(of, sessionPlace), inArray(sessionPlace.registrationId, registrationIds)))
}

/** Stores `places`, whose room was checked under the Event lock. */
export async function insert(tx: EventTx, of: LockedEvent, places: Place[]): Promise<void> {
  if (!places.length) return
  const { organizationId, id: eventId } = of
  await tx
    .insert(sessionPlace)
    .values(places.map((place) => ({ ...place, organizationId, eventId })))
}

const listedFields = {
  ...timeFields,
  title: agendaSession.title,
  room: agendaSession.room,
} as const

/**
 * The Sessions, in no order, that the active tickets `personId` bought or claimed for the Event with
 * `shortCode` have a place in, by Registration. Empty while its agenda is hidden.
 */
export async function listOfPerson(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<Map<string, RowOf<typeof listedFields>[]>> {
  const rows = await db
    .select({ registrationId: sessionPlace.registrationId, session: listedFields })
    .from(sessionPlace)
    .innerJoin(
      registration,
      and(
        eq(registration.organizationId, sessionPlace.organizationId),
        eq(registration.eventId, sessionPlace.eventId),
        eq(registration.id, sessionPlace.registrationId),
      ),
    )
    .innerJoin(event, joinItsEvent)
    .innerJoin(order, joinItsOrder)
    .innerJoin(
      agendaSession,
      and(
        eq(agendaSession.organizationId, sessionPlace.organizationId),
        eq(agendaSession.eventId, sessionPlace.eventId),
        eq(agendaSession.id, sessionPlace.sessionId),
      ),
    )
    .where(
      and(
        eq(event.shortCode, shortCode),
        isNotNull(event.agendaPublishedAt),
        eq(registration.status, 'active'),
        or(eq(order.personId, personId), eq(registration.personId, personId)),
      ),
    )
  const byTicket = new Map<string, RowOf<typeof listedFields>[]>()
  for (const { registrationId, session } of rows) {
    byTicket.set(registrationId, [...(byTicket.get(registrationId) ?? []), session])
  }
  return byTicket
}
