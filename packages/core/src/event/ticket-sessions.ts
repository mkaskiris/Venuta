import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as registrations from '@venuta/db/event/registration.repository'
import * as sessionPlaces from '@venuta/db/event/session-place.repository'
import { byAgendaOrder } from './agenda-order.ts'
import { closedToEdits, type EventClosed } from './event.ts'
import {
  changesTo,
  choicesFor,
  coversLimited,
  hasChange,
  type RefusedSessions,
  type SessionChoice,
  type SessionNumber,
  sessionNumber,
} from './session-choice.ts'

type Choosing = NonNullable<Awaited<ReturnType<typeof sessionPlaces.findChoosingOfOrg>>>

/** `changeable` says whether the Event lets anyone change its tickets' Sessions now, and `number` how many it must have. */
type TicketSessions = {
  version: number
  changeable: boolean
  number: SessionNumber | null
  choices: SessionChoice[]
}

function takesChoices(event: Pick<Choosing, 'status' | 'endsAt' | 'agendaPublishedAt'>, now: Date) {
  return event.agendaPublishedAt !== null && !closedToEdits(event, now)
}

/** Read after the ticket's version: a save in between is then refused as stale, never overwritten. */
async function readChoices(db: Db, tickets: Choosing[]): Promise<Map<string, TicketSessions>> {
  const [event] = tickets
  if (!event) return new Map()
  const now = new Date()
  const key = { organizationId: event.organizationId, id: event.eventId }
  const [sessions, places] = await Promise.all([
    sessionPlaces.listSessions(db, key),
    sessionPlaces.listOf(
      db,
      key,
      tickets.map(({ id }) => id),
    ),
  ])
  return new Map(
    tickets.map(({ id, version, admits }) => {
      const own = places.filter((place) => place.registrationId === id)
      const choices = choicesFor({ admits, places: own }, sessions, event, now)
      const number = sessionNumber(admits, own.length)
      return [id, { version, changeable: takesChoices(event, now), number, choices }]
    }),
  )
}

/**
 * The Sessions of the ticket `registrationId` for the Event with `shortCode`, and those it can
 * choose, for the Person who holds it: whoever claimed it, else its Buyer. Undefined when they
 * hold no such active ticket, or while the agenda is hidden.
 */
export async function findSessionChoices(
  db: Db,
  shortCode: string,
  registrationId: string,
  personId: string,
) {
  const held = await sessionPlaces.listChoosingOfPerson(db, shortCode, personId)
  const ticket = held.find(({ id }) => id === registrationId)
  if (!ticket?.agendaPublishedAt) return undefined
  return (await readChoices(db, [ticket])).get(registrationId)
}

/** Which of the tickets `personId` holds for the Event with `shortCode` have a Session to take or give up. */
export async function listTicketsWithChoices(db: Db, shortCode: string, personId: string) {
  const held = await sessionPlaces.listChoosingOfPerson(db, shortCode, personId)
  const [event] = held
  if (!event || !takesChoices(event, new Date())) return new Set<string>()
  const found = await readChoices(db, held)
  return new Set(
    held.flatMap(({ id, admits }) => (hasChange(admits, found.get(id)?.choices ?? []) ? [id] : [])),
  )
}

/**
 * The same of the active ticket `registrationId` of the Org's Event with `shortCode`, also while
 * its agenda is hidden. Callers check the reader is a Member.
 */
export async function findAttendeeSessions(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
) {
  const ticket = await sessionPlaces.findChoosingOfOrg(db, orgId, shortCode, registrationId)
  if (!ticket) return undefined
  return (await readChoices(db, [ticket])).get(registrationId)
}

/**
 * The Sessions each of the tickets `ids` has a place in, in agenda order, of those `personId` bought
 * or claimed. None while the agenda is hidden.
 */
export async function sessionsOfTickets(db: Db, ids: string[], personId: string) {
  const byTicket = await sessionPlaces.listOfPerson(db, { registrationIds: ids }, personId)
  for (const sessions of byTicket.values()) sessions.sort(byAgendaOrder)
  return byTicket
}

/** What the email of the active ticket `id`, which `personId` bought or claimed, says about its Sessions. */
export async function sessionsForHolder(
  db: Db,
  event: { organizationId: string; shortCode: string },
  id: string,
  personId: string,
) {
  const [byTicket, needsPlaces] = await Promise.all([
    sessionsOfTickets(db, [id], personId),
    coversLimitedNow(db, event, id),
  ])
  return { sessions: byTicket.get(id) ?? [], needsPlaces }
}

/** Whether the active ticket `id` covers a Session with a limit, while its places can change. */
async function coversLimitedNow(
  db: Db,
  { organizationId, shortCode }: { organizationId: string; shortCode: string },
  id: string,
) {
  const now = new Date()
  const ticket = await sessionPlaces.findChoosingOfOrg(db, organizationId, shortCode, id)
  if (!ticket || !takesChoices(ticket, now)) return false
  const sessions = await sessionPlaces.listSessions(db, { organizationId, id: ticket.eventId })
  return coversLimited(ticket.admits, sessions, ticket, now)
}

type Changed =
  | Result<
      { version: number },
      EventClosed | 'AGENDA_HIDDEN' | 'REGISTRATION_NOT_ACTIVE' | 'REGISTRATION_CONFLICT'
    >
  | RefusedSessions
  | { ok: false; reason: 'SESSION_CHECKED_IN'; session: string }

/**
 * Gives the ticket `registrationId` for the Event with `shortCode` places in exactly `sessionIds`,
 * from its `version`, or changes nothing. A place it keeps is always fine; one it takes needs a
 * Session it covers that people choose and that has room, and none it takes or gives up may have
 * started, nor one it gives up have checked it in. One for a number of Sessions keeps its number.
 * Only the Person who holds the ticket may: whoever claimed it, else its Buyer.
 * Undefined when they neither bought nor claimed such a ticket.
 */
export function changeSessions(
  db: Db,
  shortCode: string,
  registrationId: string,
  personId: string,
  version: number,
  sessionIds: string[],
): Promise<Changed | Result<never, 'TICKET_NOT_EDITABLE'> | undefined> {
  return events.withLockedEvent(db, { publicShortCode: shortCode }, async (tx, event) => {
    const ticket = await registrations.findOfPerson(tx, event, registrationId, personId)
    if (!ticket) return undefined
    // Claiming a ticket leaves its version as it was.
    if (ticket.personId !== null && ticket.personId !== personId) return fail('TICKET_NOT_EDITABLE')
    return change(tx, event, ticket, version, sessionIds)
  })
}

/** Does the same for any ticket of the Org's Event with `shortCode`. Callers check the Member may. */
export function changeAttendeeSessions(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  version: number,
  sessionIds: string[],
): Promise<Changed | undefined> {
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const ticket = await registrations.findCheckIn(tx, event, registrationId)
    return ticket && change(tx, event, ticket, version, sessionIds)
  })
}

async function change(
  tx: events.EventTx,
  event: events.LockedEvent,
  ticket: Pick<registrations.CheckInRow, 'id' | 'status' | 'version' | 'admits'>,
  version: number,
  sessionIds: string[],
): Promise<Changed> {
  // Read once the lock is held: a Session can start while this waits for it.
  const now = new Date()
  const closed = closedToEdits(event, now)
  if (closed) return fail(closed)
  if (ticket.status !== 'active') return fail('REGISTRATION_NOT_ACTIVE')
  if (ticket.version !== version) return fail('REGISTRATION_CONFLICT')
  if (event.agendaPublishedAt === null) return fail('AGENDA_HIDDEN')
  const sessions = await sessionPlaces.listSessions(tx, event)
  const places = await sessionPlaces.listOf(tx, event, [ticket.id])
  const choices = choicesFor({ admits: ticket.admits, places }, sessions, event, now)
  const checkedInAt = choices.find(({ id, checkedIn }) => checkedIn && !sessionIds.includes(id))
  if (checkedInAt) return { ok: false, reason: 'SESSION_CHECKED_IN', session: checkedInAt.title }
  const changes = changesTo(choices, sessionIds, sessionNumber(ticket.admits, places.length))
  if (!changes.ok) return changes
  const changed = changes.value
  if (!changed.length) return ok({ version })
  await sessionPlaces.remove(
    tx,
    event,
    ticket.id,
    changed.flatMap(({ id, held }) => (held ? [id] : [])),
  )
  await sessionPlaces.insert(
    tx,
    event,
    changed.flatMap(({ id, held }) => (held ? [] : [{ registrationId: ticket.id, sessionId: id }])),
  )
  return ok({ version: await registrations.raiseVersion(tx, event, ticket) })
}
