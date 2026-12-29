import { dateMistake, timeMistake } from '#/components/date-time-field'
import { dateAndTime, timeProblems, toWallClock } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

export const timeFields = ['startDate', 'startTime', 'endDate', 'endTime'] as const
export type TimeField = (typeof timeFields)[number]
/** A form's start and end: dates are `YYYY-MM-DD` and times `HH:mm`, or what was typed while it can't be read. */
export type Times = Record<TimeField, string>

/** An optional start and end as a form holds them, blank for none. */
export function timesOf(startsAt: Date | null, endsAt: Date | null, timeZone: string): Times {
  const held = (at: Date | null) =>
    at ? dateAndTime(toWallClock(at, timeZone)) : (['', ''] as const)
  const [startDate, startTime] = held(startsAt)
  const [endDate, endTime] = held(endsAt)
  return { startDate, startTime, endDate, endTime }
}

/** `times` as wall-clock times, null for one left blank. */
export function wallClocksOf({ startDate, startTime, endDate, endTime }: Times) {
  const wallClock = (date: string, time: string) =>
    date.trim() || time.trim() ? `${date}T${time}` : null
  return { startsAt: wallClock(startDate, startTime), endsAt: wallClock(endDate, endTime) }
}

/**
 * What is wrong with the start and end, in `timeZone`. An error about a time as a whole marks its
 * date too. When `optional`, either may be left blank, its date and time both. When `mayHaveEnded`,
 * the end may be in the past.
 */
export function timeErrors(
  { startDate, startTime, endDate, endTime }: Times,
  timeZone: string,
  { optional = false, mayHaveEnded = false } = {},
): Partial<Record<TimeField, string | null>> {
  const { startsAt, endsAt } = timeProblems(
    {
      startsAt: `${startDate}T${startTime}`,
      endsAt: `${endDate}T${endTime}`,
      timeZone,
    },
    mayHaveEnded ? null : undefined,
  )
  const errorsOf = (date: string, time: string, dateMissing: string) =>
    optional && !date.trim() && !time.trim()
      ? { date: null, time: null }
      : {
          date: date.trim() ? dateMistake(date) : dateMissing,
          time: time.trim() ? timeMistake(time) : m.time_missing(),
        }
  const start = errorsOf(startDate, startTime, m.events_starts_at_missing())
  const end = errorsOf(endDate, endTime, m.events_ends_at_missing())
  return {
    startDate: startsAt ?? start.date,
    startTime: startsAt ?? start.time,
    endDate: endsAt ?? end.date,
    endTime: endsAt ?? end.time,
  }
}
