import { type Db, fail, ok, type Result } from '@venuta/db'
import * as events from '@venuta/db/event/event.repository'
import type { ImageRefusal } from '../images/image-check.ts'
import type { ImageStore } from '../images/image-store.ts'
import { discardImage, storeImage } from '../images/stored-image.ts'
import { closedToEdits } from './event.ts'
import type { EventImageSlot } from './event-image-slot.ts'

const keyColumns = { cover: 'coverKey', banner: 'bannerKey' } as const satisfies Record<
  EventImageSlot,
  keyof events.EventRow
>

/**
 * Stores `file` as the image in `slot` of the Org's Event with `shortCode`, or removes the image
 * when null, if the Event takes edits and is still at `version`. Returns undefined when the Org
 * has no such Event. The image store is only called outside the Event's lock (docs/adr/0005,
 * 0009). Callers check the Member may.
 */
export async function setEventImage(
  db: Db,
  store: ImageStore,
  orgId: string,
  shortCode: string,
  version: number,
  slot: EventImageSlot,
  file: Blob | null,
): Promise<
  | Result<
      { key: string | null; version: number },
      ImageRefusal | 'EVENT_CANCELLED' | 'EVENT_ENDED' | 'EVENT_CONFLICT'
    >
  | undefined
> {
  const found = await events.findByShortCode(db, orgId, shortCode)
  if (!found) return undefined
  const stored = file ? await storeImage(store, `events/${found.id}/${slot}`, file) : ok(null)
  if (!stored.ok) return stored
  const key = stored.value
  const now = new Date()
  const column = keyColumns[slot]
  const saved = await events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const closed = closedToEdits(event, now)
    if (closed) return fail(closed)
    if (event.version !== version) return fail('EVENT_CONFLICT')
    const updated = await events.updateImageKey(tx, event, version, column, key)
    return updated && ok({ version: updated.version, replacedKey: event[column] })
  })
  const unused = saved?.ok ? saved.value.replacedKey : key
  if (unused) await discardImage(store, unused)
  return saved?.ok ? ok({ key, version: saved.value.version }) : saved
}
