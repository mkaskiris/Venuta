import { and, eq, inArray, isNotNull, or, type SQL } from 'drizzle-orm'
import type { Db } from '../index.ts'
import {
  type EventKey,
  type EventTx,
  type LockedEvent,
  type RowOf,
  underEvent,
} from './event.repository.ts'
import {
  agendaSession,
  event,
  order,
  registration,
  sessionPlace,
  ticketType,
} from './event.schema.ts'
import { heldBy, joinItsEvent, joinItsOrder, joinItsTicketType } from './registration.repository.ts'
import { placeFields, toMinute } from './session.repository.ts'
import { admittedDays } from './ticket-type.repository.ts'

type Place = Pick<typeof sessionPlace.$inferSelect, 'registrationId' | 'sessionId'>

const timeFields = {
  id: agendaSession.id,
  day: agendaSession.day,
  startsAt: toMinute(agendaSession.startsAt),
  endsAt: toMinute(agendaSession.endsAt),
} as const

const listedFields = {
  ...timeFields,
  title: agendaSession.title,
  room: agendaSession.room,
} as const

const roomFields = { ...listedFields, ...placeFields } as const

/** The Event's Sessions, each with its limit and how many have a place, in no order. */
export function listSessions(db: Db | EventTx, of: EventKey): Promise<RowOf<typeof roomFields>[]> {
  return db.select(roomFields).from(agendaSession).where(underEvent(of, agendaSession))
}

export async function findSession(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<RowOf<typeof roomFields> | undefined> {
  const [found] = await tx
    .select(roomFields)
    .from(agendaSession)
    .where(and(underEvent(of, agendaSession), eq(agendaSession.id, id)))
  return found
}

/** The places of the Event's Registrations `registrationIds`, cancelled ones too, each with its Check-in at the Session. */
export async function listOf(
  db: Db | EventTx,
  of: EventKey,
  registrationIds: string[],
): Promise<(Place & Pick<typeof sessionPlace.$inferSelect, 'checkedInAt'>)[]> {
  if (!registrationIds.length) return []
  return db
    .select({
      registrationId: sessionPlace.registrationId,
      sessionId: sessionPlace.sessionId,
      checkedInAt: sessionPlace.checkedInAt,
    })
    .from(sessionPlace)
    .where(and(underEvent(of, sessionPlace), inArray(sessionPlace.registrationId, registrationIds)))
}

export async function insert(tx: EventTx, of: LockedEvent, places: Place[]): Promise<void> {
  if (!places.length) return
  const { organizationId, id: eventId } = of
  await tx
    .insert(sessionPlace)
    .values(places.map((place) => ({ ...place, organizationId, eventId })))
}

/** Frees the places of the locked Event's Registration `registrationId` in `sessionIds`. */
export async function remove(
  tx: EventTx,
  of: LockedEvent,
  registrationId: string,
  sessionIds: string[],
): Promise<void> {
  if (!sessionIds.length) return
  await tx
    .delete(sessionPlace)
    .where(
      and(
        underEvent(of, sessionPlace),
        eq(sessionPlace.registrationId, registrationId),
        inArray(sessionPlace.sessionId, sessionIds),
      ),
    )
}

/** Marks the ticket checked in at the Session at `at`, giving it a place there when it has none. */
export async function checkIn(
  tx: EventTx,
  { organizationId, id: eventId }: LockedEvent,
  place: Place,
  at: Date,
): Promise<void> {
  await tx
    .insert(sessionPlace)
    .values({ ...place, organizationId, eventId, checkedInAt: at })
    .onConflictDoUpdate({
      target: [sessionPlace.registrationId, sessionPlace.sessionId],
      set: { checkedInAt: at },
    })
}

/** Clears the ticket's Check-in at the Session and keeps its place. */
export async function undoCheckIn(
  tx: EventTx,
  of: LockedEvent,
  { registrationId, sessionId }: Place,
): Promise<void> {
  await tx
    .update(sessionPlace)
    .set({ checkedInAt: null })
    .where(
      and(
        underEvent(of, sessionPlace),
        eq(sessionPlace.registrationId, registrationId),
        eq(sessionPlace.sessionId, sessionId),
      ),
    )
}

const choosingFields = {
  id: registration.id,
  version: registration.version,
  days: admittedDays,
  organizationId: event.organizationId,
  eventId: event.id,
  status: event.status,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  agendaPublishedAt: event.agendaPublishedAt,
} as const

type ChoosingRow = RowOf<typeof choosingFields>

/** The active tickets in `scope` of the Event with `shortCode`, each with what says which Sessions it can choose. */
function listChoosing(db: Db, shortCode: string, scope: SQL | undefined): Promise<ChoosingRow[]> {
  return db
    .select(choosingFields)
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .innerJoin(order, joinItsOrder)
    .innerJoin(ticketType, joinItsTicketType)
    .where(and(eq(event.shortCode, shortCode), eq(registration.status, 'active'), scope))
}

/** Of the tickets `personId` holds: claimed ones, and those they bought that nobody has claimed. */
export function listChoosingOfPerson(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<ChoosingRow[]> {
  return listChoosing(db, shortCode, heldBy(personId))
}

/** The ticket `registrationId` of the Org's Event. */
export async function findChoosingOfOrg(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
): Promise<ChoosingRow | undefined> {
  const [found] = await listChoosing(
    db,
    shortCode,
    and(eq(registration.organizationId, orgId), eq(registration.id, registrationId)),
  )
  return found
}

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
