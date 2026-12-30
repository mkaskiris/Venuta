import type { Admission } from './admission.ts'
import type { EventDates } from './agenda.ts'
import type { SessionTimes } from './agenda-order.ts'
import { overlaps, refusalToTake, type SessionToChoose } from './session-choice.ts'

/**
 * Those of `sessions` a new ticket gets a place in without choosing: each chosen one it covers that
 * has room and hasn't started, unless two of those overlap. None for a number of Sessions.
 */
export function automaticPlaces<T extends SessionToChoose>(
  admits: Admission,
  sessions: T[],
  event: EventDates,
  now: Date,
): T[] {
  if (admits.kind === 'sessions') return []
  return withoutRivals(
    sessions.filter((session) => refusalToTake(admits, session, event, now) === null),
  )
}

/** Those of `sessions` that run at the same time as no other of them. */
export function withoutRivals<T extends SessionTimes>(sessions: T[]): T[] {
  return sessions.filter(
    (session) => !sessions.some((other) => other !== session && overlaps(session, other)),
  )
}
