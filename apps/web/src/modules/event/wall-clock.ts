import { Temporal } from 'temporal-polyfill'
import { getLocale } from '#/paraglide/runtime'

// Events are entered and shown as wall-clock times in their own time zone and
// stored as UTC instants (docs/adr/0003). Core sees only an Event's instants; a
// Session's day and clock times it keeps as entered.

/** A wall-clock time to the minute, as `<input type="datetime-local">` reads and writes it. */
export const wallClockPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

/**
 * The instant at `wallClock` (`YYYY-MM-DDTHH:mm`) in `timeZone`. A time the
 * clocks skip reads as the same time an hour on, and a time they repeat as its
 * first occurrence (Temporal's 'compatible', as calendars do). Throws for a
 * date not on the calendar, such as 30 February.
 */
export function toInstant(wallClock: string, timeZone: string) {
  const plain = Temporal.PlainDateTime.from(wallClock, { overflow: 'reject' })
  const zoned = plain.toZonedDateTime(timeZone, {
    disambiguation: 'compatible',
  })
  return new Date(zoned.epochMilliseconds)
}

/** The wall-clock time (`YYYY-MM-DDTHH:mm`) of `instant` in `timeZone`. */
export function toWallClock(instant: Date, timeZone: string) {
  return Temporal.Instant.fromEpochMilliseconds(instant.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'minute' })
}

/** `instant` as a date and time in `timeZone`, with the zone's name, in the page's locale. */
export function formatInZone(instant: Date, timeZone: string) {
  return new Date(instant).toLocaleString(getLocale(), {
    // Not dateStyle and timeStyle: browsers refuse them alongside timeZoneName.
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  })
}

/** The date `date` (`YYYY-MM-DD`) as "Friday 7 May", or "Fri 7 May" when `short`, in the page's locale. */
export function formatDay(date: string, width: 'long' | 'short') {
  const parts = new Intl.DateTimeFormat(getLocale(), {
    weekday: width,
    day: 'numeric',
    month: width,
    timeZone: 'UTC',
  }).formatToParts(new Date(`${date}T00:00Z`))
  return (['weekday', 'day', 'month'] as const)
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join(' ')
}

/** The clock time `time` (`HH:mm`) in the page's locale. */
export function formatClockTime(time: string) {
  return new Date(`1970-01-01T${time}Z`).toLocaleTimeString(getLocale(), {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  })
}
