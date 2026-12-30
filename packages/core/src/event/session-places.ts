import type { EventTx, LockedEvent } from '@venuta/db/event/event.repository'
import * as sessionPlaces from '@venuta/db/event/session-place.repository'
import { automaticPlaces, hasRoom } from './automatic-places.ts'
import { daysLeft } from './ticket-days.ts'

/**
 * Gives the new `tickets` their places, one after the other, so two of them never share the last one.
 * One that `replaces` a held Registration keeps that one's, except in a Session that filled up after
 * it was released. The others get the automatic ones for their `days`.
 */
export async function takePlaces(
  tx: EventTx,
  event: LockedEvent,
  tickets: { id: string; days: number[] | null; replaces: string | undefined }[],
  now: Date,
): Promise<void> {
  let sessions = await sessionPlaces.listSessions(tx, event)
  const held = await sessionPlaces.listOf(
    tx,
    event,
    tickets.flatMap(({ replaces }) => replaces ?? []),
  )
  const taken = []
  for (const { id: registrationId, days, replaces } of tickets) {
    const sessionIds = replaces
      ? sessions
          .filter(
            (session) =>
              hasRoom(session) &&
              held.some((p) => p.registrationId === replaces && p.sessionId === session.id),
          )
          .map(({ id }) => id)
      : automaticPlaces(days && daysLeft(days, event), sessions, event, now)
    taken.push(...sessionIds.map((sessionId) => ({ registrationId, sessionId })))
    sessions = sessions.map((session) =>
      sessionIds.includes(session.id)
        ? { ...session, chosenCount: session.chosenCount + 1 }
        : session,
    )
  }
  await sessionPlaces.insert(tx, event, taken)
}
