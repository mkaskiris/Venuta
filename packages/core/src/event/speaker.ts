import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as speakers from '@venuta/db/event/speaker.repository'
import { closedToEdits, type EventClosed } from './event.ts'
import type { SpeakerInput } from './speaker-input.ts'

export type Speaker = speakers.SpeakerRow

/**
 * The Org's Event with `shortCode`'s Speakers in order, or undefined when the
 * Org has no such Event. Callers check the reader may.
 */
export function listSpeakers(db: Db, orgId: string, shortCode: string) {
  return speakers.listOfEvent(db, orgId, shortCode)
}

/**
 * Adds a new Speaker at the end of the list of the Org's Event with `shortCode`,
 * or returns undefined when the Org has none. Callers check the Member may.
 */
export function addSpeaker(
  db: Db,
  orgId: string,
  shortCode: string,
  input: SpeakerInput,
): Promise<Result<Speaker, EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const ids = { id: crypto.randomUUID(), speakerId: crypto.randomUUID() }
    return ok(await speakers.insert(tx, event, { ...input, ...ids }))
  })
}

/**
 * Changes the Speaker `id` of the Org's Event with `shortCode`, if they are still
 * at `version`, or returns undefined when the Event has no such Speaker. Callers
 * check the Member may.
 */
export function updateSpeaker(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  input: SpeakerInput,
): Promise<Result<Speaker, 'SPEAKER_CONFLICT' | EventClosed> | undefined> {
  return withSpeaker(db, orgId, shortCode, id, version, (tx, event) =>
    speakers.update(tx, event, id, version, input),
  )
}

/** Removes the Speaker `id` as `updateSpeaker` changes them. */
export function removeSpeaker(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
): Promise<Result<null, 'SPEAKER_CONFLICT' | EventClosed> | undefined> {
  return withSpeaker(db, orgId, shortCode, id, version, async (tx, event) => {
    await speakers.remove(tx, event, id, version)
    return null
  })
}

/** Runs `write` with the Event locked, once it takes edits and has the Speaker `id` at `version`. */
function withSpeaker<T extends object | null>(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  write: (tx: events.EventTx, event: events.LockedEvent) => Promise<T | undefined>,
): Promise<Result<T, 'SPEAKER_CONFLICT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await speakers.findVersion(tx, event, id)
    if (stored === undefined) return undefined
    if (stored !== version) return fail('SPEAKER_CONFLICT')
    const written = await write(tx, event)
    return written === undefined ? undefined : ok(written)
  })
}
