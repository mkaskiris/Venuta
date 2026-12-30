import { Temporal } from 'temporal-polyfill'
import { dateIn, dayOfDate, type EventDates, lastDayOf, sessionDate } from './agenda.ts'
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
  const { epochMilliseconds } = Temporal.PlainDate.from(
    sessionDate(event, day + 1),
  ).toZonedDateTime({ timeZone: event.timeZone, plainTime: { hour: dayEndsAtHour } })
  return new Date(epochMilliseconds)
}

export function daysOfEvent(event: EventDates) {
  const last = Math.min(lastDayOf(event), sessionLimits.day)
  return Array.from({ length: last }, (_, index) => index + 1)
}

/** Whether a ticket covers the current day; between midnight and 06:00 two are. `days` is null for the whole Event. */
export function coversNow(
  days: number[] | null,
  event: Omit<EventDates, 'endsAt'>,
  now: Date,
): boolean {
  if (!days) return true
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

/** When the last of `days` ends, or the Event if sooner. Undefined when the Event has none of them left. */
export function lastAdmission(days: number[] | null, event: EventDates): Date | undefined {
  if (!days) return event.endsAt
  const last = daysLeft(days, event).at(-1)
  if (last === undefined) return undefined
  const end = endOfDay(event, last)
  return end < event.endsAt ? end : event.endsAt
}

/** The dates (`YYYY-MM-DD`) a ticket for `days` still admits on, or all it was for when none is left. */
export function admittedDates(days: number[], event: EventDates) {
  const left = daysLeft(days, event)
  return (left.length ? left : days).map((day) => sessionDate(event, day))
}

/** The first and last date a ticket is for. For the whole Event, a night that ends by 06:00 doesn't add one. */
export function ticketDates(days: number[] | null, event: EventDates) {
  const dates = days && admittedDates(days, event)
  const first = dates?.[0] ?? sessionDate(event, 1)
  const last = dates
    ? (dates.at(-1) ?? first)
    : dateBegun(event.timeZone, event.endsAt.getTime() - 1).toString()
  // A short night can begin and end before 06:00.
  return { first, last: last < first ? first : last }
}

/** Whether everyone promised `before`, days or dates, is still admitted to it with `after`. */
export function keepsAdmission<T extends number | string>(before: T[] | null, after: T[] | null) {
  if (!before || !after) return before === after
  return before.every((day) => after.includes(day))
}
