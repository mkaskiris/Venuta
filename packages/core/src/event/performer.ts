import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import * as performers from '@venuta/db/event/performer.repository'
import * as sessions from '@venuta/db/event/session.repository'
import type { ImageRefusal } from '../images/image-check.ts'
import type { ImageStore } from '../images/image-store.ts'
import { copyImage, discardImage, storeImage } from '../images/stored-image.ts'
import type { PageInput } from '../page.ts'
import { byAgendaOrder } from './agenda-order.ts'
import { closedToEdits, type EventClosed, orgOfEvent } from './event.ts'
import { namesEachOnce } from './names-each-once.ts'
import type { PerformerInput } from './performer-input.ts'
import { eventSlug } from './short-code.ts'

export type Performer = performers.PerformerRow

/**
 * The Org's Event with `shortCode`'s Performers in order, or undefined when the
 * Org has no such Event. Callers check the reader may.
 */
export function listPerformers(db: Db, orgId: string, shortCode: string) {
  return performers.listOfEvent(db, orgId, shortCode)
}

/** The Performer `id` of the Published or Cancelled Event with `shortCode`, as anyone may see them. */
export async function findPublishedPerformer(db: Db, shortCode: string, id: string) {
  const found = await performers.findOfPublished(db, shortCode, id)
  if (!found) return undefined
  const { performer, performerId, event } = found
  const { organizationId, title, startsAt, endsAt, timeZone } = event
  const [org, others, agenda] = await Promise.all([
    orgOfEvent(db, organizationId),
    performers.listOtherPublishedEvents(db, organizationId, performerId, event.id),
    sessions.listOfPublished(db, shortCode),
  ])
  return {
    performer,
    event: { title, slug: eventSlug(title, event.shortCode), startsAt, endsAt, timeZone },
    sessions: agenda
      .filter((session) => session.performers.some((each) => each.id === id))
      .sort(byAgendaOrder),
    org: { name: org.name },
    otherEvents: others.map(({ shortCode, ...other }) => ({
      ...other,
      slug: eventSlug(other.title, shortCode),
    })),
  }
}

/**
 * Adds a new Performer at the end of the list of the Org's Event with `shortCode`,
 * or returns undefined when the Org has none. Callers check the Member may.
 */
export function addPerformer(
  db: Db,
  orgId: string,
  shortCode: string,
  input: PerformerInput,
): Promise<Result<Performer, EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const ids = { id: crypto.randomUUID(), performerId: crypto.randomUUID() }
    return ok(await performers.insert(tx, event, { ...input, ...ids }))
  })
}

/** The Performers `copyPerformer` can add for the name `search`. Callers check the Member may. */
export async function findPerformerMatches(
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
    ? performers.listMatching(db, orgId, event.id, text, page)
    : { items: [], nextCursor: null }
}

/**
 * Adds the Performer `id` of another of the Org's Events, as the same human and with their own copy
 * of the photo, as `addPerformer` adds a new one.
 */
export async function copyPerformer(
  db: Db,
  store: ImageStore,
  orgId: string,
  shortCode: string,
  id: string,
): Promise<Result<Performer, 'PERFORMER_ALREADY_ADDED' | EventClosed> | undefined> {
  const [found, source] = await Promise.all([
    events.findByShortCode(db, orgId, shortCode),
    performers.findOfOrg(db, orgId, id),
  ])
  if (!found || !source) return undefined
  const { performerId, kind, name, headline, company, bio } = source
  const photoKey =
    source.photoKey && (await copyImage(store, `events/${found.id}/performers`, source.photoKey))
  const now = new Date()
  const added = await events.withLockedEvent(
    db,
    { orgId, shortCode },
    async (tx, event): Promise<Result<Performer, 'PERFORMER_ALREADY_ADDED' | EventClosed>> => {
      const closed = closedToEdits(event, now)
      if (closed) return fail(closed)
      if (await performers.isOnEvent(tx, event, performerId)) return fail('PERFORMER_ALREADY_ADDED')
      const values = { kind, name, headline, company, bio, photoKey, performerId }
      return ok(await performers.insert(tx, event, { ...values, id: crypto.randomUUID() }))
    },
  )
  if (!added?.ok && photoKey) await discardImage(store, photoKey)
  return added
}

/**
 * Changes the Performer `id` of the Org's Event with `shortCode`, if they are still
 * at `version`, or returns undefined when the Event has no such Performer. Callers
 * check the Member may.
 */
export function updatePerformer(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  input: PerformerInput,
): Promise<Result<Performer, 'PERFORMER_CONFLICT' | EventClosed> | undefined> {
  return withPerformer(db, orgId, shortCode, id, version, (tx, event) =>
    performers.update(tx, event, id, version, input),
  )
}

/** Sets the photo of the Performer `id`, or removes it when null, as `updatePerformer` changes them. */
export async function setPerformerPhoto(
  db: Db,
  store: ImageStore,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  file: Blob | null,
): Promise<Result<Performer, ImageRefusal | 'PERFORMER_CONFLICT' | EventClosed> | undefined> {
  const found = await events.findByShortCode(db, orgId, shortCode)
  if (!found) return undefined
  const stored = file ? await storeImage(store, `events/${found.id}/performers`, file) : ok(null)
  if (!stored.ok) return stored
  const photoKey = stored.value
  const saved = await withPerformer(
    db,
    orgId,
    shortCode,
    id,
    version,
    async (tx, event, before) => {
      const performer = await performers.update(tx, event, id, version, { photoKey })
      return performer && { performer, replacedKey: before.photoKey }
    },
  )
  const unused = saved?.ok ? saved.value.replacedKey : photoKey
  if (unused) await discardImage(store, unused)
  return saved?.ok ? ok(saved.value.performer) : saved
}

/** Puts the Event's Performers in the order of `ids`; of two at once the later wins. Callers check the Member may. */
export function reorderPerformers(
  db: Db,
  orgId: string,
  shortCode: string,
  ids: string[],
): Promise<Result<null, 'PERFORMERS_CHANGED' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    if (!namesEachOnce(ids, await performers.idsOnEvent(tx, event)))
      return fail('PERFORMERS_CHANGED')
    await performers.reorder(tx, event, ids)
    return ok(null)
  })
}

/** Removes the Performer `id` as `updatePerformer` changes them, and their photo's file. */
export async function removePerformer(
  db: Db,
  store: ImageStore,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
): Promise<Result<null, 'PERFORMER_CONFLICT' | EventClosed> | undefined> {
  const removed = await withPerformer(
    db,
    orgId,
    shortCode,
    id,
    version,
    async (tx, event, { photoKey }) => {
      await performers.remove(tx, event, id, version)
      return { photoKey }
    },
  )
  if (!removed?.ok) return removed
  if (removed.value.photoKey) await discardImage(store, removed.value.photoKey)
  return ok(null)
}

/** Runs `write` with the Event locked, once it takes edits and has the Performer `id` at `version`. */
function withPerformer<T extends object>(
  db: Db,
  orgId: string,
  shortCode: string,
  id: string,
  version: number,
  write: (
    tx: events.EventTx,
    event: events.LockedEvent,
    before: Performer,
  ) => Promise<T | undefined>,
): Promise<Result<T, 'PERFORMER_CONFLICT' | EventClosed> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    const stored = await performers.find(tx, event, id)
    if (!stored) return undefined
    if (stored.version !== version) return fail('PERFORMER_CONFLICT')
    const written = await write(tx, event, stored)
    return written === undefined ? undefined : ok(written)
  })
}
