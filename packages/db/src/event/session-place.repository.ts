import { and, eq, inArray, isNotNull, or, type SQL } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { checkedIn } from './checked-in.ts'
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
import {
  heldBy,
  holderFields,
  joinItsEvent,
  joinItsOrder,
  joinItsTicketType,
  stillPaying,
} from './registration.repository.ts'
import { placeFields, theSession, toMinute } from './session.repository.ts'
import { admission } from './ticket-type.repository.ts'

type Place = Pick<typeof sessionPlace.$inferSelect, 'registrationId' | 'sessionId'>

const joinItsRegistration: SQL | undefined = and(
  eq(registration.organizationId, sessionPlace.organizationId),
  eq(registration.eventId, sessionPlace.eventId),
  eq(registration.id, sessionPlace.registrationId),
)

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

export type ListedSession = RowOf<typeof listedFields>

const roomFields = { ...listedFields, ...placeFields } as const

/** The Event's Sessions, each with its limit and how many have a place, in no order. */
export function listSessions(db: Db | EventTx, of: EventKey): Promise<RowOf<typeof roomFields>[]> {
  return db.select(roomFields).from(agendaSession).where(underEvent(of, agendaSession))
}

const doorFields = {
  ...timeFields,
  entry: agendaSession.entry,
  places: agendaSession.places,
} as const

export async function findSession(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<RowOf<typeof doorFields> | undefined> {
  const [found] = await tx.select(doorFields).from(agendaSession).where(theSession(of, id))
  return found
}

/** The places of the Event's Registrations `registrationIds`, cancelled ones too. */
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

const sessionHolderFields = {
  ...holderFields,
  admits: admission,
  /** At the entrance; `listOf` has its Check-ins at Sessions. */
  checkedIn,
} as const

export type SessionHolder = RowOf<typeof sessionHolderFields>

/** The active tickets with a place in the locked Event's Session `sessionId`. */
export function listHolders(
  tx: EventTx,
  of: LockedEvent,
  sessionId: string,
): Promise<SessionHolder[]> {
  return tx
    .select(sessionHolderFields)
    .from(sessionPlace)
    .innerJoin(registration, joinItsRegistration)
    .innerJoin(order, joinItsOrder)
    .innerJoin(ticketType, joinItsTicketType)
    .where(
      and(
        underEvent(of, sessionPlace),
        eq(sessionPlace.sessionId, sessionId),
        eq(registration.status, 'active'),
      ),
    )
}

/** The Buyers of unpaid Orders with a place in the locked Event's Session `sessionId`. */
export function listPendingBuyers(
  tx: EventTx,
  of: LockedEvent,
  sessionId: string,
): Promise<{ id: string }[]> {
  return tx
    .selectDistinct({ id: order.personId })
    .from(sessionPlace)
    .innerJoin(registration, joinItsRegistration)
    .innerJoin(order, joinItsOrder)
    .where(and(underEvent(of, sessionPlace), eq(sessionPlace.sessionId, sessionId), stillPaying))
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
  admits: admission,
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
 * The Sessions, in no order, that tickets `personId` bought or claimed have a place in, by
 * Registration: the active ones for the Event with `shortCode`, or `registrationIds`, active or not.
 * None of an Event whose agenda is hidden.
 */
export async function listOfPerson(
  db: Db,
  of: { shortCode: string } | { registrationIds: string[] },
  personId: string,
): Promise<Map<string, ListedSession[]>> {
  if ('registrationIds' in of && !of.registrationIds.length) return new Map()
  const rows = await db
    .select({ registrationId: sessionPlace.registrationId, session: listedFields })
    .from(sessionPlace)
    .innerJoin(registration, joinItsRegistration)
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
        'shortCode' in of
          ? and(eq(event.shortCode, of.shortCode), eq(registration.status, 'active'))
          : inArray(registration.id, of.registrationIds),
        isNotNull(event.agendaPublishedAt),
        or(eq(order.personId, personId), eq(registration.personId, personId)),
      ),
    )
  const byTicket = new Map<string, ListedSession[]>()
  for (const { registrationId, session } of rows) {
    byTicket.set(registrationId, [...(byTicket.get(registrationId) ?? []), session])
  }
  return byTicket
}
