import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as performers from '@venuta/db/event/performer.repository'
import * as sessions from '@venuta/db/event/session.repository'
import { byAgendaOrder } from './agenda-order.ts'
import { closedToEdits, type EventClosed } from './event.ts'
import type { SessionInput } from './session-input.ts'

export type Session = sessions.SessionRow

/**
 * The Org's Event with `shortCode`'s Sessions in agenda order, or undefined when the
 * Org has no such Event. Callers check the reader may.
 */
export async function listSessions(db: Db, orgId: string, shortCode: string) {
  const listed = await sessions.listOfEvent(db, orgId, shortCode)
  return listed?.sort(byAgendaOrder)
}

/**
 * Adds a Session with its Performers to the Org's Event with `shortCode`, or returns
 * undefined when the Org has none. Callers check the Member may.
 */
export function addSession(
  db: Db,
  orgId: string,
  shortCode: string,
  { performerIds, ...values }: SessionInput,
): Promise<Result<Session, 'PERFORMER_NOT_ON_EVENT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    if (!(await allOnEvent(tx, event, performerIds))) return fail('PERFORMER_NOT_ON_EVENT')
    return ok(await sessions.insert(tx, event, crypto.randomUUID(), values, performerIds))
  })
}

type LimitTooLow = { ok: false; reason: 'SESSION_LIMIT_BELOW_CHOSEN'; chosenCount: number }

/**
 * Changes the Session `id` of the Org's Event with `shortCode` and replaces its Performers,
 * if it is still at `version`, or returns undefined when the Event has no such Session. Those who
 * chose it keep their places, also once it is open or without a limit.
 * Callers check the Member may.
 */
export function updateSession(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  { performerIds, ...values }: SessionInput,
): Promise<
  | Result<Session, 'SESSION_CONFLICT' | 'PERFORMER_NOT_ON_EVENT' | EventClosed>
  | LimitTooLow
  | undefined
> {
  return withSession(db, orgId, shortCode, id, version, async (tx, event, { chosenCount }) => {
    if (values.places !== null && values.places < chosenCount) {
      return { ok: false, reason: 'SESSION_LIMIT_BELOW_CHOSEN', chosenCount } as const
    }
    if (!(await allOnEvent(tx, event, performerIds))) return fail('PERFORMER_NOT_ON_EVENT')
    const updated = await sessions.update(tx, event, id, version, values, performerIds)
    return updated && ok(updated)
  })
}

/** Deletes the Session `id`, if `updateSession` could change it. */
export function deleteSession(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
): Promise<Result<null, 'SESSION_CONFLICT' | EventClosed> | undefined> {
  return withSession(db, orgId, shortCode, id, version, async (tx, event) => {
    await sessions.remove(tx, event, id, version)
    return ok(null)
  })
}

/** Runs `write` with the Event locked, once it takes edits and has the Session `id` at `version`. */
function withSession<R>(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  write: (
    tx: events.EventTx,
    event: events.LockedEvent,
    stored: { chosenCount: number },
  ) => Promise<R>,
): Promise<R | Result<never, 'SESSION_CONFLICT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await sessions.findState(tx, event, id)
    if (stored === undefined) return undefined
    if (stored.version !== version) return fail('SESSION_CONFLICT')
    return write(tx, event, stored)
  })
}

async function allOnEvent(tx: events.EventTx, event: events.LockedEvent, performerIds: string[]) {
  if (!performerIds.length) return true
  const onEvent = await performers.idsOnEvent(tx, event)
  return performerIds.every((id) => onEvent.has(id))
}
