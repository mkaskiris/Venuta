import { endsNextDay, lastDayOf, sessionDate, sessionLimits } from '@venuta/core/rules'
import { m } from '#/paraglide/messages'
import type { Event } from './event.queries'
import { formatClockTime, formatDay } from './wall-clock'

type EventDates = Pick<Event, 'startsAt' | 'endsAt' | 'timeZone'>

/** "Day 1 · Friday 7 May", or only the date for a day outside the Event's dates. */
export function dayLabel(event: EventDates, day: number, width: 'long' | 'short') {
  const date = formatDay(sessionDate(event, day), width)
  return day >= 1 && day <= lastDayOf(event) ? m.agenda_day({ day, date }) : date
}

/**
 * The days a Session can be put on: from the day before the Event to the day after it, and
 * each of `kept` that the Event's dates have since changed to leave outside them.
 */
export function daysToChoose(event: EventDates, kept: number[]) {
  const last = Math.min(lastDayOf(event) + 1, sessionLimits.day)
  const offered = Array.from({ length: last + 1 }, (_, day) => day)
  return [...new Set([...offered, ...kept])].sort((a, b) => a - b)
}

/** `sessions`, which are in agenda order, under the day each is on. */
export function byDay<T extends { day: number }>(sessions: T[]) {
  return [...new Set(sessions.map(({ day }) => day))].map((day) => ({
    day,
    sessions: sessions.filter((session) => session.day === day),
  }))
}

/** `byDay` with visitors' headings: none when one day holds the Event and all its `sessions`. */
export function byHeadedDay<T extends { day: number }>(event: EventDates, sessions: T[]) {
  const oneDay = lastDayOf(event) === 1 && sessions.every(({ day }) => day === 1)
  return byDay(sessions).map(({ day, sessions }) => ({
    day,
    heading: oneDay ? null : dayLabel(event, day, 'long'),
    sessions,
  }))
}

export function sessionTimes(session: { startsAt: string; endsAt: string }) {
  const times = { start: formatClockTime(session.startsAt), end: formatClockTime(session.endsAt) }
  return endsNextDay(session) ? m.agenda_times_next_day(times) : m.agenda_times(times)
}
