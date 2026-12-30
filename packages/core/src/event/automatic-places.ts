import type { EventDates } from './agenda.ts'
import { overlaps, refusalToTake, type SessionToChoose } from './session-choice.ts'

/**
 * Those of `sessions` a new ticket for `days` gets a place in without choosing: each chosen
 * one it covers that has room and hasn't started, unless two of those overlap.
 */
export function automaticPlaces<T extends SessionToChoose>(
  days: number[] | null,
  sessions: T[],
  event: EventDates,
  now: Date,
): T[] {
  const offered = sessions.filter((session) => refusalToTake(days, session, event, now) === null)
  return offered.filter(
    (session) => !offered.some((other) => other !== session && overlaps(session, other)),
  )
}
