import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as sessions from '@venuta/db/event/session.repository'
import * as speakers from '@venuta/db/event/speaker.repository'
import type { ImageRefusal } from '../images/image-check.ts'
import type { ImageStore } from '../images/image-store.ts'
import { copyImage, discardImage, storeImage } from '../images/stored-image.ts'
import type { PageInput } from '../page.ts'
import { byAgendaOrder } from './agenda-order.ts'
import { closedToEdits, type EventClosed, orgOfEvent } from './event.ts'
import { eventSlug } from './short-code.ts'
import type { SpeakerInput } from './speaker-input.ts'

export type Speaker = speakers.SpeakerRow

/**
 * The Org's Event with `shortCode`'s Speakers in order, or undefined when the
 * Org has no such Event. Callers check the reader may.
 */
export function listSpeakers(db: Db, orgId: string, shortCode: string) {
  return speakers.listOfEvent(db, orgId, shortCode)
}

/** The Speaker `id` of the Published or Cancelled Event with `shortCode`, as anyone may see them. */
export async function findPublishedSpeaker(db: Db, shortCode: string, id: string) {
  const found = await speakers.findOfPublished(db, shortCode, id)
  if (!found) return undefined
  const { speaker, speakerId, event } = found
  const { organizationId, title, startsAt, endsAt, timeZone } = event
  const [org, others, agenda] = await Promise.all([
    orgOfEvent(db, organizationId),
    speakers.listOtherPublishedEvents(db, organizationId, speakerId, event.id),
    sessions.listOfPublished(db, shortCode),
  ])
  return {
    speaker,
    event: { title, slug: eventSlug(title, event.shortCode), startsAt, endsAt, timeZone },
    sessions: agenda
      .filter((session) => session.speakers.some((each) => each.id === id))
      .sort(byAgendaOrder),
    org: { name: org.name },
    otherEvents: others.map(({ shortCode, ...other }) => ({
      ...other,
      slug: eventSlug(other.title, shortCode),
    })),
  }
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

/** The Speakers `copySpeaker` can add for the name `search`. Callers check the Member may. */
export async function findSpeakerMatches(
  db: Db,
  orgId: string,
  shortCode: string,
  search: string,
  page: PageInput,
) {
  const event = await events.findByShortCode(db, orgId, shortCode)
  if (!event) return undefined
  const text = search.trim()
  return text
    ? speakers.listMatching(db, orgId, event.id, text, page)
    : { items: [], nextCursor: null }
}

/**
 * Adds the Speaker `id` of another of the Org's Events, as the same human and with their own copy
 * of the photo, as `addSpeaker` adds a new one.
 */
export async function copySpeaker(
  db: Db,
  store: ImageStore,
  orgId: string,
  shortCode: string,
  id: string,
): Promise<Result<Speaker, 'SPEAKER_ALREADY_ADDED' | EventClosed> | undefined> {
  const [found, source] = await Promise.all([
    events.findByShortCode(db, orgId, shortCode),
    speakers.findOfOrg(db, orgId, id),
  ])
  if (!found || !source) return undefined
  const { speakerId, name, headline, company, bio } = source
  const photoKey =
    source.photoKey && (await copyImage(store, `events/${found.id}/speakers`, source.photoKey))
  const now = new Date()
  const added = await events.withLockedEvent(
    db,
    { orgId, shortCode },
    async (tx, event): Promise<Result<Speaker, 'SPEAKER_ALREADY_ADDED' | EventClosed>> => {
      const closed = closedToEdits(event, now)
      if (closed) return fail(closed)
      if (await speakers.isOnEvent(tx, event, speakerId)) return fail('SPEAKER_ALREADY_ADDED')
      const values = { name, headline, company, bio, photoKey, speakerId }
      return ok(await speakers.insert(tx, event, { ...values, id: crypto.randomUUID() }))
    },
  )
  if (!added?.ok && photoKey) await discardImage(store, photoKey)
  return added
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

/** Sets the photo of the Speaker `id`, or removes it when null, as `updateSpeaker` changes them. */
export async function setSpeakerPhoto(
  db: Db,
  store: ImageStore,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  file: Blob | null,
): Promise<Result<Speaker, ImageRefusal | 'SPEAKER_CONFLICT' | EventClosed> | undefined> {
  const found = await events.findByShortCode(db, orgId, shortCode)
  if (!found) return undefined
  const stored = file ? await storeImage(store, `events/${found.id}/speakers`, file) : ok(null)
  if (!stored.ok) return stored
  const photoKey = stored.value
  const saved = await withSpeaker(db, orgId, shortCode, id, version, async (tx, event, before) => {
    const speaker = await speakers.update(tx, event, id, version, { photoKey })
    return speaker && { speaker, replacedKey: before.photoKey }
  })
  const unused = saved?.ok ? saved.value.replacedKey : photoKey
  if (unused) await discardImage(store, unused)
  return saved?.ok ? ok(saved.value.speaker) : saved
}

/** Puts the Event's Speakers in the order of `ids`; of two at once the later wins. Callers check the Member may. */
export function reorderSpeakers(
  db: Db,
  orgId: string,
  shortCode: string,
  ids: string[],
): Promise<Result<null, 'SPEAKERS_CHANGED' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const onEvent = await speakers.idsOnEvent(tx, event)
    const sent = new Set(ids)
    const eachOnce = ids.length === sent.size && sent.size === onEvent.size
    if (!eachOnce || !ids.every((id) => onEvent.has(id))) return fail('SPEAKERS_CHANGED')
    await speakers.reorder(tx, event, ids)
    return ok(null)
  })
}

/** Removes the Speaker `id` as `updateSpeaker` changes them, and their photo's file. */
export async function removeSpeaker(
  db: Db,
  store: ImageStore,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
): Promise<Result<null, 'SPEAKER_CONFLICT' | EventClosed> | undefined> {
  const removed = await withSpeaker(
    db,
    orgId,
    shortCode,
    id,
    version,
    async (tx, event, { photoKey }) => {
      await speakers.remove(tx, event, id, version)
      return { photoKey }
    },
  )
  if (!removed?.ok) return removed
  if (removed.value.photoKey) await discardImage(store, removed.value.photoKey)
  return ok(null)
}

/** Runs `write` with the Event locked, once it takes edits and has the Speaker `id` at `version`. */
function withSpeaker<T extends object>(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  write: (tx: events.EventTx, event: events.LockedEvent, before: Speaker) => Promise<T | undefined>,
): Promise<Result<T, 'SPEAKER_CONFLICT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await speakers.find(tx, event, id)
    if (!stored) return undefined
    if (stored.version !== version) return fail('SPEAKER_CONFLICT')
    const written = await write(tx, event, stored)
    return written === undefined ? undefined : ok(written)
  })
}
