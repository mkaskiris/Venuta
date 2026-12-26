import { z } from 'zod'
import { dateIn, sessionDate } from './agenda.ts'

/** How many days before the Event's start day its details close; null for when it ends. */
export const detailsCloseDays = z.number().int().min(1).max(90).nullable()

type DetailsClose = { startsAt: Date; timeZone: string; detailsCloseDaysBefore: number | null }

/**
 * The last date (`YYYY-MM-DD`), in the Event's time zone, on which details can change, or null
 * when they stay open until the Event ends.
 */
export function detailsLastDay({ detailsCloseDaysBefore: days, ...event }: DetailsClose) {
  // Day 1 is the start day.
  return days === null ? null : sessionDate(event, 1 - days)
}

/** Whether the last day for details, when the Event has one, is over at `now`. */
export function detailsDayPassed(event: DetailsClose, now: Date) {
  const last = detailsLastDay(event)
  return last !== null && dateIn(event.timeZone, now.getTime()).toString() > last
}
