import { Temporal } from 'temporal-polyfill'
import type { Admission } from './admission.ts'
import { dateIn, dayOfDate, type EventDates, instantOn, lastDayOf, sessionDate } from './agenda.ts'
import { sessionLimits } from './session-input.ts'

/** A day lasts until this hour of the next morning. */
const dayEndsAtHour = 6

/** The date the day `instant` belongs to began on: before 06:00, still the day before. */
function dateBegun(timeZone: string, epochMilliseconds: number) {
  const date = dateIn(timeZone, epochMilliseconds)
  const { hour } =
    Temporal.Instant.fromEpochMilliseconds(epochMilliseconds).toZonedDateTimeISO(timeZone)
  return hour < dayEndsAtHour ? date.subtract({ days: 1 }) : date
}

function endOfDay(event: Omit<EventDates, 'endsAt'>, day: number) {
  return instantOn(event, day + 1, `0${dayEndsAtHour}:00`)
}

export function daysOfEvent(event: EventDates) {
  const last = Math.min(lastDayOf(event), sessionLimits.day)
  return Array.from({ length: last }, (_, index) => index + 1)
}

/** Whether one of `days` is current; between midnight and 06:00 two are. */
export function coversNow(days: number[], event: Omit<EventDates, 'endsAt'>, now: Date): boolean {
  const current = [dateIn, dateBegun].map((dateAt) =>
    dayOfDate(event, dateAt(event.timeZone, now.getTime()).toString()),
  )
  return days.some((day) => current.includes(day))
}

/** Those of `days` the Event still has: shortening it can leave some out. */
export function daysLeft(days: number[], event: EventDates) {
  const last = lastDayOf(event)
  return days.filter((day) => day <= last)
}

/** When the last day a ticket is for ends, or the Event if sooner. Undefined when the Event has none of them left. */
export function lastAdmission(admits: Admission, event: EventDates): Date | undefined {
  if (admits.kind !== 'days') return event.endsAt
  const last = daysLeft(admits.days, event).at(-1)
  if (last === undefined) return undefined
  const end = endOfDay(event, last)
  return end < event.endsAt ? end : event.endsAt
}

/** The dates (`YYYY-MM-DD`) a ticket for `days` still admits on, or all it was for when none is left. */
export function admittedDates(days: number[], event: EventDates) {
  const left = daysLeft(days, event)
  return (left.length ? left : days).map((day) => sessionDate(event, day))
}

export function datedAdmission(admits: Admission, event: EventDates): Admission<string> {
  return admits.kind === 'days' ? { ...admits, days: admittedDates(admits.days, event) } : admits
}

/** What a ticket admits to, and the Sessions on it, in agenda order. */
export type DatedTicket = { admits: Admission; sessions: { day: number }[] }

/** The dates a ticket is for: its days, or those of the Sessions on it. Null when it has none of its own. */
export function ownDates({ admits, sessions }: DatedTicket, event: EventDates) {
  if (admits.kind === 'days') return admittedDates(admits.days, event)
  if (admits.kind === 'event' || !sessions.length) return null
  return [...new Set(sessions.map(({ day }) => sessionDate(event, day)))]
}

/** The first of `dates` whose day isn't over. */
export function nextDate(dates: string[], timeZone: string, now: Date) {
  const current = dateBegun(timeZone, now.getTime()).toString()
  return dates.find((date) => date >= current)
}

/**
 * The first and last date a ticket is for: the Event's, unless it has its own. A night that ends
 * by 06:00 doesn't add one to the Event's.
 */
export function ticketDates(ticket: DatedTicket, event: EventDates) {
  const dates = ownDates(ticket, event)
  const first = dates?.[0] ?? sessionDate(event, 1)
  const last = dates
    ? (dates.at(-1) ?? first)
    : dateBegun(event.timeZone, event.endsAt.getTime() - 1).toString()
  // A short night can begin and end before 06:00.
  return { first, last: last < first ? first : last }
}

/** Whether everyone promised `before` is still admitted to it with `after`. */
export function keepsAdmission<Day extends number | string>(
  before: Admission<Day>,
  after: Admission<Day>,
): boolean {
  switch (before.kind) {
    case 'event':
      return after.kind === 'event'
    case 'days':
      return after.kind === 'days' && before.days.every((day) => after.days.includes(day))
    case 'sessions':
      return after.kind === 'sessions' && after.count === before.count
  }
}
