import { fail, ok, type Result } from '@venuta/db'
import type { EventTx, LockedEvent } from '@venuta/db/event/event.repository'
import * as sessionPlaces from '@venuta/db/event/session-place.repository'
import { automaticPlaces } from './automatic-places.ts'
import { changesTo, choicesFor, hasRoom, type RefusedSessions } from './session-choice.ts'

type NewTicket = {
  id: string
  days: number[] | null
  replaces: string | undefined
  sessionIds: string[] | undefined
}

type Places = Parameters<typeof sessionPlaces.insert>[2]

/** `ticket` is the refused one's number in the Order. */
export type SessionIssue = RefusedSessions & { ticket: number }

/**
 * The places the new `tickets` get, one ticket after the other, so two of them never share the last
 * one, or why one can't have a Session its Buyer chose. Saves nothing: the Order can still be refused.
 * One that `replaces` a held Registration keeps that one's, except in a Session that filled up after
 * it was released. The others get what their Buyer chose, or the automatic ones for their `days`.
 */
export async function placesOf(
  tx: EventTx,
  event: LockedEvent,
  tickets: NewTicket[],
  now: Date,
): Promise<Result<Places, 'AGENDA_HIDDEN'> | SessionIssue> {
  let sessions = await sessionPlaces.listSessions(tx, event)
  const held = await sessionPlaces.listOf(
    tx,
    event,
    tickets.flatMap(({ replaces }) => replaces ?? []),
  )
  const taken = []
  for (const [index, { id: registrationId, days, replaces, sessionIds }] of tickets.entries()) {
    if (sessionIds && event.agendaPublishedAt === null) return fail('AGENDA_HIDDEN')
    const automatic = () =>
      replaces
        ? sessions.filter(
            (session) =>
              hasRoom(session) &&
              held.some((p) => p.registrationId === replaces && p.sessionId === session.id),
          )
        : automaticPlaces(days, sessions, event, now)
    const picked =
      sessionIds && changesTo(choicesFor({ days, heldIds: [] }, sessions, event, now), sessionIds)
    if (picked && !picked.ok) return { ...picked, ticket: index + 1 }
    const chosen = new Set((picked?.value ?? automatic()).map(({ id }) => id))
    taken.push(...[...chosen].map((sessionId) => ({ registrationId, sessionId })))
    sessions = sessions.map((session) =>
      chosen.has(session.id) ? { ...session, chosenCount: session.chosenCount + 1 } : session,
    )
  }
  return ok(taken)
}
