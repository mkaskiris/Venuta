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

function minutesOf(session: SessionTimes) {
  const at = (day: number, time: string) =>
    day * 1440 + Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const { day, startsAt, endsAt } = session
  return { start: at(day, startsAt), end: at(endsNextDay(session) ? day + 1 : day, endsAt) }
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
  started: boolean
  /** Why the ticket can't take a place in it now, null when it can. */
  refusal: ReturnType<typeof refusalToTake>
  /** How many places are left, once few are; null otherwise. */
  placesLeft: number | null
}

/** The Sessions a ticket for `days` covers, and those among `heldIds` it doesn't, in agenda order. */
export function choicesFor(
  { days, heldIds }: { days: number[] | null; heldIds: string[] },
  sessions: (SessionToChoose & Pick<SessionChoice, 'title' | 'room'>)[],
  event: EventDates,
  now: Date,
): SessionChoice[] {
  return sessions
    .map(({ entry, places, chosenCount, ...session }) => {
      const refusal = refusalToTake(days, { entry, places, chosenCount, ...session }, event, now)
      const left = places === null ? null : places - chosenCount
      return {
        ...session,
        held: heldIds.includes(session.id),
        started: hasStarted(session, event, now),
        refusal,
        placesLeft: refusal === null && left !== null && left <= fewLeft ? left : null,
      }
    })
    .filter(({ held, refusal }) => held || refusal !== 'uncovered')
    .sort(byAgendaOrder)
}

/** Whether its ticket can still take a place in the Session, once there is room, or give up its own. */
export function canChange({ held, started, refusal }: Omit<SessionChoice, 'placesLeft'>) {
  return !started && (held || refusal === null || refusal === 'full')
}
