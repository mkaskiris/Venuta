import { fail, ok, type Result } from '@venuta/db'
import type { EventTx, LockedEvent } from '@venuta/db/event/event.repository'
import * as sessionPlaces from '@venuta/db/event/session-place.repository'
import { automaticPlaces } from './automatic-places.ts'
import { hasRoom, refusalToTake } from './session-choice.ts'

type NewTicket = {
  id: string
  days: number[] | null
  replaces: string | undefined
  /** The Sessions its Buyer chose, or undefined for the automatic ones. */
  sessionIds: string[] | undefined
}

type Places = Parameters<typeof sessionPlaces.insert>[2]

/** `ticket` is the refused one's number in the Order. */
export type SessionIssue =
  | {
      ok: false
      reason: 'SESSION_FULL' | 'SESSION_STARTED'
      session: string
      ticket: number
    }
  | { ok: false; reason: 'SESSION_NOT_OFFERED'; ticket: number }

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
    const ticket = index + 1
    if (sessionIds?.length && event.agendaPublishedAt === null) return fail('AGENDA_HIDDEN')
    // One that is gone, or that isn't this Event's.
    if (sessionIds?.some((id) => !sessions.some((session) => session.id === id)))
      return { ok: false, reason: 'SESSION_NOT_OFFERED', ticket }
    const picked = sessions.filter(({ id }) => sessionIds?.includes(id))
    for (const session of picked) {
      const refusal = refusalToTake(days, session, event, now)
      if (refusal === null) continue
      if (refusal === 'full' || refusal === 'started') {
        const reason = refusal === 'full' ? 'SESSION_FULL' : 'SESSION_STARTED'
        return { ok: false, reason, session: session.title, ticket }
      }
      return { ok: false, reason: 'SESSION_NOT_OFFERED', ticket }
    }
    const automatic = () =>
      replaces
        ? sessions.filter(
            (session) =>
              hasRoom(session) &&
              held.some((p) => p.registrationId === replaces && p.sessionId === session.id),
          )
        : automaticPlaces(days, sessions, event, now)
    const chosen = sessionIds ? picked : automatic()
    taken.push(...chosen.map(({ id: sessionId }) => ({ registrationId, sessionId })))
    sessions = sessions.map((session) =>
      chosen.includes(session) ? { ...session, chosenCount: session.chosenCount + 1 } : session,
    )
  }
  return ok(taken)
}
