import { type EventDates, instantOn } from './agenda.ts'
import { endsNextDay, type SessionTimes } from './agenda-order.ts'
import { daysLeft } from './ticket-days.ts'

/** `places` is its limit, null for none, and `chosenCount` how many pending and active tickets have a place. */
type SessionToChoose = SessionTimes & {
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

/** Its start and end in minutes on the Event's clock, counted from Day 0. */
function minutesOf(session: SessionTimes) {
  const at = (day: number, time: string) =>
    day * 1440 + Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  const { day, startsAt, endsAt } = session
  return { start: at(day, startsAt), end: at(endsNextDay(session) ? day + 1 : day, endsAt) }
}

/** Whether the Sessions run at the same time. One that starts as the other ends doesn't. */
function overlaps(one: SessionTimes, other: SessionTimes) {
  const [a, b] = [minutesOf(one), minutesOf(other)]
  return a.start < b.end && b.start < a.end
}

/**
 * Those of `sessions` a new ticket for `days` gets a place in without choosing: each chosen
 * one it covers that has room and hasn't started, unless two of those overlap.
 */
export function automaticPlaces<T extends SessionToChoose>(
  days: number[] | null,
  sessions: T[],
  event: EventDates,
  now: Date,
): T[] {
  const offered = sessions.filter(
    (session) =>
      session.entry === 'chosen' &&
      coversSession(days, session, event) &&
      hasRoom(session) &&
      instantOn(event, session.day, session.startsAt) > now,
  )
  return offered.filter(
    (session) => !offered.some((other) => other !== session && overlaps(session, other)),
  )
}
