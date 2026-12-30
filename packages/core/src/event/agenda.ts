import { Temporal } from 'temporal-polyfill'

export type EventDates = { startsAt: Date; endsAt: Date; timeZone: string }

export function dateIn(timeZone: string, epochMilliseconds: number) {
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

/** The instant the Event's clock shows `time` (`HH:mm`) on its day `day`. */
export function instantOn(event: Omit<EventDates, 'endsAt'>, day: number, time: string) {
  const { epochMilliseconds } = Temporal.PlainDate.from(sessionDate(event, day)).toZonedDateTime({
    timeZone: event.timeZone,
    plainTime: time,
  })
  return new Date(epochMilliseconds)
}

/** The number of an Event's day on `date` (`YYYY-MM-DD`): what `sessionDate` turns into that date. */
export function dayOfDate({ startsAt, timeZone }: Omit<EventDates, 'endsAt'>, date: string) {
  return dateIn(timeZone, startsAt.getTime()).until(date).days + 1
}

/** The number of the Event's last day. One that ends at midnight doesn't reach the next day. */
export function lastDayOf({ startsAt, endsAt, timeZone }: EventDates) {
  const first = dateIn(timeZone, startsAt.getTime())
  return first.until(dateIn(timeZone, endsAt.getTime() - 1)).days + 1
}
