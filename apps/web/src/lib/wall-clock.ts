import { Temporal } from 'temporal-polyfill'
import { getLocale } from '#/paraglide/runtime'

// Events are entered and shown as wall-clock times in their own time zone and
// stored as UTC instants (docs/adr/0003). Core sees only instants.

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
