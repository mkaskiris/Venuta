import { fail, ok, type Result } from '@venuta/db'
import type { EventTx, LockedEvent } from '@venuta/db/event/event.repository'
import * as sessionPlaces from '@venuta/db/event/session-place.repository'
import type { Admission } from './admission.ts'
import { automaticPlaces } from './automatic-places.ts'
import type { SeenSession } from './order-input.ts'
import {
  changesTo,
  choicesFor,
  hasRoom,
  isSameTime,
  type RefusedSessions,
  sessionNumber,
} from './session-choice.ts'

type NewTicket = {
  id: string
  admits: Admission
  replaces: string | undefined
  /** Those its Buyer chose, undefined for its automatic ones. */
  sessions: SeenSession[] | undefined
}

type Places = Parameters<typeof sessionPlaces.insert>[2]

/** `ticket` is the refused one's number in the Order. */
export type SessionIssue = (
  | RefusedSessions
  | { ok: false; reason: 'SESSION_MOVED'; session: string }
) & { ticket: number }

/**
 * The places the new `tickets` get, one ticket after the other, so two of them never share the last
 * one, or why one can't have a Session its Buyer chose. Saves nothing: the Order can still be refused.
 * One that `replaces` a held Registration keeps that one's, moved or not, except in a Session that
 * filled up after it was released; a ticket for a number of them is then refused. The others get what
 * their Buyer chose, unless it moved since, or their automatic ones.
 */
export async function placesOf(
  tx: EventTx,
  event: LockedEvent,
  tickets: NewTicket[],
  now: Date,
): Promise<Result<Places, 'AGENDA_HIDDEN'> | SessionIssue> {
  let listed = await sessionPlaces.listSessions(tx, event)
  const held = await sessionPlaces.listOf(
    tx,
    event,
    tickets.flatMap(({ replaces }) => replaces ?? []),
  )
  const taken = []
  for (const [
    index,
    { id: registrationId, admits, replaces, sessions: seen },
  ] of tickets.entries()) {
    const ticket = index + 1
    const mustPick = admits.kind === 'sessions' && !replaces
    if ((seen || mustPick) && event.agendaPublishedAt === null) return fail('AGENDA_HIDDEN')
    let chosen: { id: string }[]
    if (replaces) {
      const kept = listed.filter(({ id }) =>
        held.some((place) => place.registrationId === replaces && place.sessionId === id),
      )
      const full = kept.find((session) => !hasRoom(session))
      if (full && admits.kind === 'sessions')
        return { ok: false, reason: 'SESSION_FULL', session: full.title, ticket }
      chosen = kept.filter(hasRoom)
    } else if (seen || mustPick) {
      const picks = seen ?? []
      const choices = choicesFor({ admits, places: [] }, listed, event, now)
      const picked = changesTo(
        choices,
        picks.map(({ id }) => id),
        sessionNumber(admits),
      )
      if (!picked.ok) return { ...picked, ticket }
      const moved = picked.value.find((session) =>
        picks.some((pick) => pick.id === session.id && !isSameTime(pick, session)),
      )
      if (moved) return { ok: false, reason: 'SESSION_MOVED', session: moved.title, ticket }
      chosen = picked.value
    } else chosen = automaticPlaces(admits, listed, event, now)
    const ids = new Set(chosen.map(({ id }) => id))
    taken.push(...[...ids].map((sessionId) => ({ registrationId, sessionId })))
    listed = listed.map((session) =>
      ids.has(session.id) ? { ...session, chosenCount: session.chosenCount + 1 } : session,
    )
  }
  return ok(taken)
}
