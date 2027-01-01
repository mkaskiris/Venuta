import type { Admission } from './admission.ts'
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

/**
 * Whether the ticket is let into the Session without having picked it. A day the Event lost covers
 * none, and a ticket for a number of Sessions covers only those it picked.
 */
function coversSession(
  admits: Admission,
  { day }: Pick<SessionTimes, 'day'>,
  event: EventDates,
): boolean {
  switch (admits.kind) {
    case 'event':
      return true
    case 'days':
      return daysLeft(admits.days, event).includes(day)
    case 'sessions':
      return false
  }
}

function isListed({ listed }: Admission, { id }: Pick<SessionToChoose, 'id'>) {
  return listed === undefined || listed.includes(id)
}

/** Whether an organizer can put the Session on the list of a ticket that `admits` to this, or take it off. */
export function canList(
  admits: Admission,
  session: Pick<SessionToChoose, 'entry' | 'day'>,
  event: EventDates,
) {
  return (
    session.entry === 'chosen' &&
    (admits.kind === 'sessions' || coversSession(admits, session, event))
  )
}

/** Whether `live` leaves out one of the Event's `sessions` that `seen` covered. A deleted one doesn't count. */
export function coversFewer(
  seen: Pick<Admission, 'listed'>,
  live: Pick<Admission, 'listed'>,
  sessions: { id: string }[],
) {
  const { listed } = live
  if (!listed) return false
  return (
    !seen.listed || sessions.some(({ id }) => seen.listed?.includes(id) && !listed.includes(id))
  )
}

/** Whether the ticket covers one of `sessions` with a limit that has not started, so its holder needs a place there. */
export function coversLimited(
  admits: Admission,
  sessions: SessionToChoose[],
  event: EventDates,
  now: Date,
) {
  return sessions.some(
    (session) =>
      session.places !== null &&
      canList(admits, session, event) &&
      isListed(admits, session) &&
      !hasStarted(session, event, now),
  )
}

export function hasStarted(session: SessionTimes, event: EventDates, now: Date) {
  return instantOn(event, session.day, session.startsAt) <= now
}

/** Why a ticket can't take a place in the Session, or null when it can. A `separate` one is on its days, but not on its list. */
export function refusalToTake(
  admits: Admission,
  session: SessionToChoose,
  event: EventDates,
  now: Date,
): 'uncovered' | 'separate' | 'open' | 'started' | 'full' | null {
  const offered =
    admits.kind === 'sessions' ? session.entry === 'chosen' : coversSession(admits, session, event)
  if (!offered) return 'uncovered'
  if (session.entry === 'open') return 'open'
  if (!isListed(admits, session)) return admits.kind === 'sessions' ? 'uncovered' : 'separate'
  if (hasStarted(session, event, now)) return 'started'
  return hasRoom(session) ? null : 'full'
}

/**
 * Why the door of a Session people choose turns away a ticket without a place in it, or null when
 * it lets it in. One that has started is no reason: people come late.
 */
export function refusalAtDoor(
  { admits }: { admits: Admission },
  session: Pick<SessionToChoose, 'id' | 'places'> & SessionTimes,
  event: EventDates,
): 'TICKET_NOT_FOR_SESSION' | 'NO_PLACE_IN_SESSION' | null {
  if (!coversSession(admits, session, event) || !isListed(admits, session))
    return 'TICKET_NOT_FOR_SESSION'
  return session.places === null ? null : 'NO_PLACE_IN_SESSION'
}

const endDay = (session: SessionTimes) => (endsNextDay(session) ? session.day + 1 : session.day)

export function instantsOf(session: SessionTimes, event: Omit<EventDates, 'endsAt'>) {
  return {
    startsAt: instantOn(event, session.day, session.startsAt),
    endsAt: instantOn(event, endDay(session), session.endsAt),
  }
}

function hasEnded(session: SessionTimes, event: Omit<EventDates, 'endsAt'>, now: Date) {
  return instantsOf(session, event).endsAt <= now
}

/** Whether those who chose the Session hear that it moves or is deleted: not once it ended, nor while they can't see it. */
export function tellsHolders(
  session: SessionTimes,
  event: Omit<EventDates, 'endsAt'> & { agendaPublishedAt: Date | null },
  now: Date,
) {
  return event.agendaPublishedAt !== null && !hasEnded(session, event, now)
}

/** Sessions for a door to pick from, each half in agenda order: those on now or still to come, then the ended ones. */
export function doorOrder<T extends SessionTimes & { id: string; title: string }>(
  sessions: T[],
  event: Omit<EventDates, 'endsAt'>,
  now: Date,
): T[] {
  const inOrder = [...sessions].sort(byAgendaOrder)
  return [
    ...inOrder.filter((session) => !hasEnded(session, event, now)),
    ...inOrder.filter((session) => hasEnded(session, event, now)),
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

/** The Sessions a ticket covers or can pick, those that need a separate one, and those of its `places` it can't, in agenda order. */
export function choicesFor(
  ticket: { admits: Admission; places: { sessionId: string; checkedInAt: Date | null }[] },
  sessions: (SessionToChoose & Pick<SessionChoice, 'title' | 'room'>)[],
  event: EventDates,
  now: Date,
): SessionChoice[] {
  return sessions
    .map(({ entry, places, chosenCount, ...session }) => {
      const refusal = refusalToTake(
        ticket.admits,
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

/** Whether its ticket has one of `choices` to take or give up. With all of its number, only by a swap. */
export function hasChange(admits: Admission, choices: SessionChoice[]) {
  const held = choices.filter((choice) => choice.held)
  const isFull = admits.kind === 'sessions' && held.length >= admits.count
  if (isFull && !held.some(canChange)) return false
  return choices.some((choice) => !(isFull && choice.held) && canChange(choice))
}

export type SessionNumber = { least: number; most: number }

/**
 * How many Sessions a ticket must have, null for any number: exactly its number, or while it has
 * fewer, `held`, no less than that. Only a deleted Session leaves it with fewer. A new one has no `held`.
 */
export function sessionNumber(admits: Admission, held?: number): SessionNumber | null {
  if (admits.kind !== 'sessions') return null
  return { least: Math.min(held ?? admits.count, admits.count), most: admits.count }
}

export const isSameTime = (one: SessionTimes, other: SessionTimes) =>
  one.day === other.day && one.startsAt === other.startsAt && one.endsAt === other.endsAt

export type RefusedSessions =
  | { ok: false; reason: 'SESSION_FULL' | 'SESSION_STARTED'; session: string }
  | { ok: false; reason: 'SESSION_NOT_OFFERED' }
  | { ok: false; reason: 'SESSION_COUNT_WRONG'; count: number }

/** Those of its `choices` a ticket takes or gives up to have exactly `sessionIds`, or why it can't. */
export function changesTo(
  choices: SessionChoice[],
  sessionIds: string[],
  number: SessionNumber | null,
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
  const picked = new Set(sessionIds).size
  if (number && (picked < number.least || picked > number.most))
    return { ok: false, reason: 'SESSION_COUNT_WRONG', count: number.most }
  return { ok: true, value: changed }
}
