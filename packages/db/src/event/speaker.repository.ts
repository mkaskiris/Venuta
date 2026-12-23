import { and, asc, desc, eq, gt, ne, notInArray, or, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import { contains } from '../search.ts'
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

const summaryFields = {
  id: eventSpeaker.id,
  name: eventSpeaker.name,
  headline: eventSpeaker.headline,
  company: eventSpeaker.company,
  photoKey: eventSpeaker.photoKey,
} as const

/** A Speaker without their bio, as the public Event page and the picker list them. */
export type SpeakerSummaryRow = RowOf<typeof summaryFields>

/** The Speakers of the Published or Cancelled Event with `shortCode`, in any Org, in order. */
export function listOfPublished(db: Db, shortCode: string): Promise<SpeakerSummaryRow[]> {
  return db
    .select(summaryFields)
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
): Promise<SpeakerSummaryRow[]> {
  return db
    .select(summaryFields)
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

const publicPageFields = { ...summaryFields, bio: eventSpeaker.bio } as const

const eventOfSpeakerFields = {
  id: event.id,
  organizationId: event.organizationId,
  title: event.title,
  shortCode: event.shortCode,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
} as const

export type PublishedSpeakerRow = {
  speaker: RowOf<typeof publicPageFields>
  speakerId: string
  event: RowOf<typeof eventOfSpeakerFields>
}

/** The Speaker `id` of the Published or Cancelled Event with `shortCode`, in any Org. */
export async function findOfPublished(
  db: Db,
  shortCode: string,
  id: string,
): Promise<PublishedSpeakerRow | undefined> {
  const [found] = await db
    .select({
      speaker: publicPageFields,
      speakerId: eventSpeaker.speakerId,
      event: eventOfSpeakerFields,
    })
    .from(eventSpeaker)
    .innerJoin(
      event,
      and(
        eq(event.id, eventSpeaker.eventId),
        eq(event.organizationId, eventSpeaker.organizationId),
      ),
    )
    .where(and(eq(event.shortCode, shortCode), eq(eventSpeaker.id, id), isPublic))
  return found
}

const otherEventFields = {
  title: event.title,
  shortCode: event.shortCode,
  startsAt: event.startsAt,
  timeZone: event.timeZone,
} as const

/** The Org's Published Events with a copy of `speakerId`, but for the Event `eventId`, latest start first. */
export function listOtherPublishedEvents(
  db: Db,
  orgId: string,
  speakerId: string,
  eventId: string,
): Promise<RowOf<typeof otherEventFields>[]> {
  return db
    .select(otherEventFields)
    .from(eventSpeaker)
    .innerJoin(event, and(eq(event.id, eventSpeaker.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(eventSpeaker.organizationId, orgId),
        eq(eventSpeaker.speakerId, speakerId),
        ne(event.id, eventId),
        eq(event.status, 'published'),
      ),
    )
    .orderBy(desc(event.startsAt), desc(event.id))
}

/** The Org's Speakers named like `text` and not on the Event `eventId`, each as most recently added. */
export async function listMatching(
  db: Db,
  orgId: string,
  eventId: string,
  text: string,
  { cursor, limit }: PageRequest,
): Promise<Page<SpeakerSummaryRow>> {
  const ofOrg = eq(eventSpeaker.organizationId, orgId)
  const alreadyAdded = db
    .select({ speakerId: eventSpeaker.speakerId })
    .from(eventSpeaker)
    .where(and(ofOrg, eq(eventSpeaker.eventId, eventId)))
  const latest = db
    .selectDistinctOn([eventSpeaker.speakerId], summaryFields)
    .from(eventSpeaker)
    .where(and(ofOrg, notInArray(eventSpeaker.speakerId, alreadyAdded)))
    .orderBy(eventSpeaker.speakerId, desc(eventSpeaker.createdAt), desc(eventSpeaker.id))
    .as('latest')
  // Scoped to the Org, so another Org's cursor matches nothing.
  const at = sql`(select ${eventSpeaker.name} from ${eventSpeaker} where ${and(ofOrg, eq(eventSpeaker.id, cursor ?? ''))})`
  const after = cursor
    ? or(gt(latest.name, at), and(eq(latest.name, at), gt(latest.id, cursor)))
    : undefined
  const rows = await db
    .select()
    .from(latest)
    .where(and(contains(latest.name, text), after))
    .orderBy(asc(latest.name), asc(latest.id))
    .limit(limit + 1)
  return toPage(rows, limit)
}

/** The Speaker `id` of any of the Org's Events, with the `speakerId` their copies share. */
export async function findOfOrg(
  db: Db,
  orgId: string,
  id: string,
): Promise<(SpeakerRow & { speakerId: string }) | undefined> {
  const [found] = await db
    .select({ ...speakerFields, speakerId: eventSpeaker.speakerId })
    .from(eventSpeaker)
    .where(and(eq(eventSpeaker.organizationId, orgId), eq(eventSpeaker.id, id)))
  return found
}

export async function isOnEvent(tx: EventTx, of: LockedEvent, speakerId: string): Promise<boolean> {
  const [found] = await tx
    .select({ id: eventSpeaker.id })
    .from(eventSpeaker)
    .where(and(underEvent(of, eventSpeaker), eq(eventSpeaker.speakerId, speakerId)))
  return Boolean(found)
}

/** The ids of the Speakers on the Event now. */
export async function idsOnEvent(tx: EventTx, of: LockedEvent): Promise<Set<string>> {
  const rows = await tx
    .select({ id: eventSpeaker.id })
    .from(eventSpeaker)
    .where(underEvent(of, eventSpeaker))
  return new Set(rows.map(({ id }) => id))
}

/** Adds the Speaker at the end of the Event's list. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  values: SpeakerValues & { id: string; speakerId: string; photoKey?: string | null },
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

/** Puts the Event's Speakers in the order of `ids`, which must hold each of them once. */
export async function reorder(tx: EventTx, of: LockedEvent, ids: string[]): Promise<void> {
  await tx
    .update(eventSpeaker)
    .set({ position: sql`array_position(${sql.param(ids)}::text[], ${eventSpeaker.id}) - 1` })
    .where(underEvent(of, eventSpeaker))
}

export async function remove(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
): Promise<void> {
  await tx.delete(eventSpeaker).where(and(theSpeaker(of, id), eq(eventSpeaker.version, version)))
}
