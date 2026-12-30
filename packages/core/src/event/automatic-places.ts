import type { EventDates } from './agenda.ts'
import type { SessionTimes } from './agenda-order.ts'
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
  return withoutRivals(
    sessions.filter((session) => refusalToTake(days, session, event, now) === null),
  )
}

/** Those of `sessions` that run at the same time as no other of them. */
export function withoutRivals<T extends SessionTimes>(sessions: T[]): T[] {
  return sessions.filter(
    (session) => !sessions.some((other) => other !== session && overlaps(session, other)),
  )
}
