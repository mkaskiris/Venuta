import type { Session } from '@venuta/core'
import { lastDayOf, sessionDate, sessionLimits } from '@venuta/core/rules'
import { m } from '#/paraglide/messages'
import type { Event } from './event.queries'
import { formatDay } from './wall-clock'

type EventDates = Pick<Event, 'startsAt' | 'endsAt' | 'timeZone'>

/** "Day 1 · Friday 7 May", or only the date for a day outside the Event's dates. */
export function dayLabel(event: EventDates, day: number, width: 'long' | 'short') {
  const date = formatDay(sessionDate(event, day), width)
  return day >= 1 && day <= lastDayOf(event) ? m.agenda_day({ day, date }) : date
}

/**
 * The days a Session can be put on: from the day before the Event to the day after it, and
 * `current` when the Event's dates have changed since and left it outside them.
 */
export function daysToChoose(event: EventDates, current: number) {
  const last = Math.min(lastDayOf(event) + 1, sessionLimits.day)
  const days = Array.from({ length: last + 1 }, (_, day) => day)
  return days.includes(current) ? days : [...days, current]
}

/** `sessions`, which are in agenda order, under the day each is on. */
export function byDay(sessions: Session[]) {
  return [...new Set(sessions.map(({ day }) => day))].map((day) => ({
    day,
    sessions: sessions.filter((session) => session.day === day),
  }))
}
