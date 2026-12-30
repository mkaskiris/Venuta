import { Temporal } from 'temporal-polyfill'
import { type EventDates, sessionDate } from './agenda.ts'
import { endsNextDay } from './agenda-order.ts'

type SessionTimes = { day: number; startsAt: string; endsAt: string }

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

/** Whether a ticket for `days`, null for the whole Event, covers the Session. */
function coversSession(days: number[] | null, { day }: Pick<SessionTimes, 'day'>) {
  return !days || days.includes(day)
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

function hasStarted(session: SessionTimes, event: Omit<EventDates, 'endsAt'>, now: Date) {
  const { epochMilliseconds } = Temporal.PlainDate.from(
    sessionDate(event, session.day),
  ).toZonedDateTime({ timeZone: event.timeZone, plainTime: session.startsAt })
  return epochMilliseconds <= now.getTime()
}

/**
 * The ids of the `sessions` a new ticket for `days` gets a place in without choosing: each chosen
 * one it covers that has room and hasn't started, unless two of those overlap.
 */
export function automaticPlaces(
  days: number[] | null,
  sessions: SessionToChoose[],
  event: Omit<EventDates, 'endsAt'>,
  now: Date,
): string[] {
  const offered = sessions.filter(
    (session) =>
      session.entry === 'chosen' &&
      coversSession(days, session) &&
      hasRoom(session) &&
      !hasStarted(session, event, now),
  )
  return offered
    .filter((session) => !offered.some((other) => other !== session && overlaps(session, other)))
    .map(({ id }) => id)
}
