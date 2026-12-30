import { type EventDates, instantOn } from './agenda.ts'
import { byAgendaOrder, endsNextDay, type SessionTimes } from './agenda-order.ts'
import { daysLeft } from './ticket-days.ts'

/** `places` is its limit, null for none, and `chosenCount` how many pending and active tickets have a place. */
export type SessionToChoose = SessionTimes & {
  id: string
  entry: 'chosen' | 'open'
  places: number | null
  chosenCount: number
}

export function hasRoom({ places, chosenCount }: Pick<SessionToChoose, 'places' | 'chosenCount'>) {
  return places === null || chosenCount < places
}

/** Whether a ticket for `days`, null for the whole Event, covers the Session. A day the Event lost covers none. */
function coversSession(
  days: number[] | null,
  { day }: Pick<SessionTimes, 'day'>,
  event: EventDates,
) {
  return !days || daysLeft(days, event).includes(day)
}

export function hasStarted(session: SessionTimes, event: EventDates, now: Date) {
  return instantOn(event, session.day, session.startsAt) <= now
}

/** Why a ticket for `days`, null for the whole Event, can't take a place in the Session, or null when it can. */
export function refusalToTake(
  days: number[] | null,
  session: SessionToChoose,
  event: EventDates,
  now: Date,
): 'uncovered' | 'open' | 'started' | 'full' | null {
  if (!coversSession(days, session, event)) return 'uncovered'
  if (session.entry === 'open') return 'open'
  if (hasStarted(session, event, now)) return 'started'
  return hasRoom(session) ? null : 'full'
}

/**
 * Why the door of a Session people choose turns away a ticket without a place in it, or null when
 * it lets it in. One that has started is no reason: people come late.
 */
export function refusalAtDoor(
  ticket: { admits: 'event' | 'days' | 'sessions'; days: number[] | null },
  session: Pick<SessionToChoose, 'places'> & SessionTimes,
  event: EventDates,
): 'TICKET_NOT_FOR_SESSION' | 'NO_PLACE_IN_SESSION' | null {
  // One for a number of Sessions covers only those it picked.
  if (ticket.admits === 'sessions' || !coversSession(ticket.days, session, event))
    return 'TICKET_NOT_FOR_SESSION'
  return session.places === null ? null : 'NO_PLACE_IN_SESSION'
}

const endDay = (session: SessionTimes) => (endsNextDay(session) ? session.day + 1 : session.day)

/** Sessions for a door to pick from, each half in agenda order: those on now or still to come, then the ended ones. */
export function doorOrder<T extends SessionTimes & { id: string; title: string }>(
  sessions: T[],
  event: Omit<EventDates, 'endsAt'>,
  now: Date,
): T[] {
  const inOrder = [...sessions].sort(byAgendaOrder)
  const hasEnded = (session: T) => instantOn(event, endDay(session), session.endsAt) <= now
  return [
    ...inOrder.filter((session) => !hasEnded(session)),
    ...inOrder.filter((session) => hasEnded(session)),
  ]
}

function minutesOf(session: SessionTimes) {
  const at = (day: number, time: string) =>
    day * 1440 + Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const { day, startsAt, endsAt } = session
  return { start: at(day, startsAt), end: at(endDay(session), endsAt) }
}

/** Whether the Sessions run at the same time. One that starts as the other ends doesn't. */
export function overlaps(one: SessionTimes, other: SessionTimes) {
  const [a, b] = [minutesOf(one), minutesOf(other)]
  return a.start < b.end && b.start < a.end
}

/** With this many places left or fewer, people see how many. */
export const fewLeft = 5

/** A Session as someone choosing for one ticket sees it. */
export type SessionChoice = SessionTimes & {
  id: string
  title: string
  room: string | null
  /** Whether the ticket has a place in it already. */
  held: boolean
  checkedIn: boolean
  started: boolean
  /** Why the ticket can't take a place in it now, null when it can. */
  refusal: ReturnType<typeof refusalToTake>
  /** How many places are left, once few are; null otherwise. */
  placesLeft: number | null
}

/** The Sessions a ticket for `days` covers, and those of its `places` it doesn't, in agenda order. */
export function choicesFor(
  ticket: { days: number[] | null; places: { sessionId: string; checkedInAt: Date | null }[] },
  sessions: (SessionToChoose & Pick<SessionChoice, 'title' | 'room'>)[],
  event: EventDates,
  now: Date,
): SessionChoice[] {
  return sessions
    .map(({ entry, places, chosenCount, ...session }) => {
      const refusal = refusalToTake(
        ticket.days,
        { entry, places, chosenCount, ...session },
        event,
        now,
      )
      const place = ticket.places.find(({ sessionId }) => sessionId === session.id)
      const left = places === null ? null : places - chosenCount
      return {
        ...session,
        held: place !== undefined,
        checkedIn: Boolean(place?.checkedInAt),
        started: hasStarted(session, event, now),
        refusal,
        placesLeft: refusal === null && left !== null && left <= fewLeft ? left : null,
      }
    })
    .filter(({ held, refusal }) => held || refusal !== 'uncovered')
    .sort(byAgendaOrder)
}

/** Whether its ticket can still take a place in the Session, once there is room, or give up its own. */
export function canChange({
  held,
  checkedIn,
  started,
  refusal,
}: Omit<SessionChoice, 'placesLeft'>) {
  return !started && !checkedIn && (held || refusal === null || refusal === 'full')
}

export type RefusedSessions =
  | { ok: false; reason: 'SESSION_FULL' | 'SESSION_STARTED'; session: string }
  | { ok: false; reason: 'SESSION_NOT_OFFERED' }

/** Those of its `choices` a ticket takes or gives up to have exactly `sessionIds`, or why it can't. */
export function changesTo(
  choices: SessionChoice[],
  sessionIds: string[],
): { ok: true; value: SessionChoice[] } | RefusedSessions {
  // Also one that is gone, or that isn't this Event's.
  if (sessionIds.some((id) => !choices.some((choice) => choice.id === id)))
    return { ok: false, reason: 'SESSION_NOT_OFFERED' }
  const changed = choices.filter(({ id, held }) => sessionIds.includes(id) !== held)
  for (const { title: session, held, started, refusal } of changed) {
    if (started) return { ok: false, reason: 'SESSION_STARTED', session }
    if (held || refusal === null) continue
    if (refusal === 'full') return { ok: false, reason: 'SESSION_FULL', session }
    return { ok: false, reason: 'SESSION_NOT_OFFERED' }
  }
  return { ok: true, value: changed }
}
