import { eventInput } from '@venuta/core/rules'
import { Temporal } from 'temporal-polyfill'
import { m } from '#/paraglide/messages'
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

/** `toInstant`, or null for a time it can't read. */
export function instantOf(wallClock: string, timeZone: string) {
  try {
    return toInstant(wallClock, timeZone)
  } catch {
    return null
  }
}

/** What is wrong with a start and end, wall-clock times in `timeZone`. With `now` null, the end may have passed. */
export function timeProblems(
  { startsAt, endsAt, timeZone }: { startsAt: string; endsAt: string; timeZone: string },
  now: Date | null = new Date(),
) {
  const start = instantOf(startsAt, timeZone)
  const end = instantOf(endsAt, timeZone)
  const problems: { startsAt?: string; endsAt?: string } = {}
  if (start && !eventInput.shape.startsAt.safeParse(start).success)
    problems.startsAt = m.events_time_out_of_range()
  if (end && !eventInput.shape.endsAt.safeParse(end).success)
    problems.endsAt = m.events_time_out_of_range()
  else if (start && end && end <= start) problems.endsAt = m.events_ends_before_start()
  else if (end && now && end <= now) problems.endsAt = m.events_ends_in_past()
  return problems
}

/** The wall-clock time (`YYYY-MM-DDTHH:mm`) of `instant` in `timeZone`. */
export function toWallClock(instant: Date, timeZone: string) {
  return Temporal.Instant.fromEpochMilliseconds(instant.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDateTime()
    .toString({ smallestUnit: 'minute' })
}

/** The clock time of `instant` in `timeZone`, as "19:00" whatever the locale: for emails and promo codes. */
export function clockOf(instant: Date, timeZone: string) {
  return toWallClock(instant, timeZone).slice(-5)
}

/** `wallClock` (`YYYY-MM-DDTHH:mm`) as the form's date and time. */
export function dateAndTime(wallClock: string): [date: string, time: string] {
  const at = wallClock.indexOf('T')
  return [wallClock.slice(0, at), wallClock.slice(at + 1)]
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

/** The day of `instant` in `timeZone`, as "Friday 7 May 2027", in the page's locale. */
export function formatFullDay(instant: Date, timeZone: string) {
  return dayInOrder(instant, timeZone, ['weekday', 'day', 'month', 'year'])
}

/** The day of `instant` in `timeZone`, as "7 May 2027", in the page's locale. */
export function formatLongDate(instant: Date, timeZone: string) {
  return dayInOrder(instant, timeZone, ['day', 'month', 'year'])
}

function dayInOrder(
  instant: Date,
  timeZone: string,
  order: ('weekday' | 'day' | 'month' | 'year')[],
) {
  const parts = new Intl.DateTimeFormat(getLocale(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).formatToParts(instant)
  return order.map((type) => parts.find((part) => part.type === type)?.value).join(' ')
}

/** How many midnights in `timeZone` are between `now` and `instant`: 0 today, 1 tomorrow. */
export function daysUntil(instant: Date, timeZone: string, now = new Date()) {
  const dayOf = (at: Date) =>
    Temporal.Instant.fromEpochMilliseconds(new Date(at).getTime())
      .toZonedDateTimeISO(timeZone)
      .toPlainDate()
  return dayOf(now).until(dayOf(instant), { largestUnit: 'day' }).days
}

export function hasPassed(instant: Date) {
  return new Date(instant).getTime() <= Date.now()
}

/** How long until the day of `startsAt` in `timeZone`, such as "Tomorrow" or "In 28 days", in the page's locale. */
export function countdown(startsAt: Date, timeZone: string) {
  if (hasPassed(startsAt)) return m.my_tickets_now()
  const text = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' }).format(
    daysUntil(startsAt, timeZone),
    'day',
  )
  return text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1)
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
