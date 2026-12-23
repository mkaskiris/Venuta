import { Temporal } from 'temporal-polyfill'

/** When an Event happens, which its Sessions' day numbers count from. */
type EventDates = { startsAt: Date; endsAt: Date; timeZone: string }

function dateIn(timeZone: string, epochMilliseconds: number) {
  return Temporal.Instant.fromEpochMilliseconds(epochMilliseconds)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
}

/**
 * The date (`YYYY-MM-DD`) of an Event's day `day`. Day 1 is the date the Event starts on in
 * its own time zone, and Day 0 the day before. The only place that turns a day into a date.
 */
export function sessionDate({ startsAt, timeZone }: Omit<EventDates, 'endsAt'>, day: number) {
  return dateIn(timeZone, startsAt.getTime())
    .add({ days: day - 1 })
    .toString()
}

/** The number of the Event's last day. One that ends at midnight doesn't reach the next day. */
export function lastDayOf({ startsAt, endsAt, timeZone }: EventDates) {
  const first = dateIn(timeZone, startsAt.getTime())
  return first.until(dateIn(timeZone, endsAt.getTime() - 1)).days + 1
}

type SessionTimes = { day: number; startsAt: string; endsAt: string }

/** Whether a Session finishes on the day after its own: its end is earlier than its start. */
export function endsNextDay({ startsAt, endsAt }: Omit<SessionTimes, 'day'>) {
  return endsAt < startsAt
}

type Listed = SessionTimes & { id: string; title: string }

/** The order an agenda lists its Sessions in: by day, then start, then title. */
export function byAgendaOrder(a: Listed, b: Listed) {
  return (
    a.day - b.day ||
    // `HH:mm` sorts as text. Ids only settle a tie.
    compareText(a.startsAt, b.startsAt) ||
    a.title.localeCompare(b.title, 'en') ||
    compareText(a.id, b.id)
  )
}

function compareText(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}
