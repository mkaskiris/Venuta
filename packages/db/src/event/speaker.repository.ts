import { and, asc, eq, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import {
  type EventTx,
  isPublic,
  type LockedEvent,
  type RowOf,
  underEvent,
} from './event.repository.ts'
import { event, eventSpeaker } from './event.schema.ts'

/** What an owner or admin sets on a Speaker, as stored. */
export type SpeakerValues = Pick<
  typeof eventSpeaker.$inferInsert,
  'name' | 'headline' | 'company' | 'bio'
>

const speakerFields = {
  id: eventSpeaker.id,
  name: eventSpeaker.name,
  headline: eventSpeaker.headline,
  company: eventSpeaker.company,
  bio: eventSpeaker.bio,
  photoKey: eventSpeaker.photoKey,
  version: eventSpeaker.version,
} as const

/** A Speaker as their Event's workspace shows them. */
export type SpeakerRow = RowOf<typeof speakerFields>

const listOrder: SQL[] = [asc(eventSpeaker.position), asc(eventSpeaker.id)]

/** The Org's Event with `shortCode`'s Speakers in order, or undefined when it has no such Event. */
export async function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<SpeakerRow[] | undefined> {
  const rows = await db
    .select({ speaker: speakerFields })
    .from(event)
    .leftJoin(
      eventSpeaker,
      and(eq(eventSpeaker.eventId, event.id), eq(eventSpeaker.organizationId, orgId)),
    )
    .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
    .orderBy(...listOrder)
  return rows.length ? rows.flatMap(({ speaker }) => speaker ?? []) : undefined
}

const publishedFields = {
  id: eventSpeaker.id,
  name: eventSpeaker.name,
  headline: eventSpeaker.headline,
  company: eventSpeaker.company,
  photoKey: eventSpeaker.photoKey,
} as const

/** A Speaker as the public Event page lists them. */
export type PublishedSpeakerRow = RowOf<typeof publishedFields>

/** The Speakers of the Published or Cancelled Event with `shortCode`, in any Org, in order. */
export function listOfPublished(db: Db, shortCode: string): Promise<PublishedSpeakerRow[]> {
  return db
    .select(publishedFields)
    .from(eventSpeaker)
    .innerJoin(
      event,
      and(
        eq(event.id, eventSpeaker.eventId),
        eq(event.organizationId, eventSpeaker.organizationId),
      ),
    )
    .where(and(eq(event.shortCode, shortCode), isPublic))
    .orderBy(...listOrder)
}

/** The Speakers of the Org's Draft with `shortCode` as its public page will list them. */
export function listOfDraft(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<PublishedSpeakerRow[]> {
  return db
    .select(publishedFields)
    .from(eventSpeaker)
    .innerJoin(event, and(eq(event.id, eventSpeaker.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(eventSpeaker.organizationId, orgId),
        eq(event.shortCode, shortCode),
        eq(event.status, 'draft'),
      ),
    )
    .orderBy(...listOrder)
}

/** Adds the Speaker at the end of the Event's list. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  values: SpeakerValues & { id: string; speakerId: string },
): Promise<SpeakerRow> {
  const [inserted] = await tx
    .insert(eventSpeaker)
    .values({
      ...values,
      organizationId: of.organizationId,
      eventId: of.id,
      position: sql`(select coalesce(max(${eventSpeaker.position}) + 1, 0)
        from ${eventSpeaker} where ${underEvent(of, eventSpeaker)})`,
    })
    .returning(speakerFields)
  if (!inserted) throw new Error(`Speaker ${values.id} was not inserted`)
  return inserted
}

const theSpeaker = (of: LockedEvent, id: string): SQL | undefined =>
  and(underEvent(of, eventSpeaker), eq(eventSpeaker.id, id))

export async function find(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<SpeakerRow | undefined> {
  const [found] = await tx.select(speakerFields).from(eventSpeaker).where(theSpeaker(of, id))
  return found
}

export async function update(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
  values: SpeakerValues | Pick<SpeakerRow, 'photoKey'>,
): Promise<SpeakerRow | undefined> {
  const [updated] = await tx
    .update(eventSpeaker)
    .set({ ...values, version: sql`${eventSpeaker.version} + 1` })
    .where(and(theSpeaker(of, id), eq(eventSpeaker.version, version)))
    .returning(speakerFields)
  return updated
}

export async function remove(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
): Promise<void> {
  await tx.delete(eventSpeaker).where(and(theSpeaker(of, id), eq(eventSpeaker.version, version)))
}
