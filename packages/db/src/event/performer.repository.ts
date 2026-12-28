import { and, asc, desc, eq, ne, notInArray, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, pageOrder, toPage } from '../paging.ts'
import { contains } from '../search.ts'
import {
  type EventTx,
  isPublic,
  type LockedEvent,
  type RowOf,
  underEvent,
} from './event.repository.ts'
import { event, eventPerformer } from './event.schema.ts'

/** What an owner or admin sets on a Performer, as stored. */
export type PerformerValues = Pick<
  typeof eventPerformer.$inferSelect,
  'kind' | 'name' | 'headline' | 'company' | 'bio'
>

const performerFields = {
  id: eventPerformer.id,
  kind: eventPerformer.kind,
  name: eventPerformer.name,
  headline: eventPerformer.headline,
  company: eventPerformer.company,
  bio: eventPerformer.bio,
  photoKey: eventPerformer.photoKey,
  version: eventPerformer.version,
} as const

/** A Performer as their Event's workspace shows them. */
export type PerformerRow = RowOf<typeof performerFields>

const listOrder: SQL[] = [asc(eventPerformer.position), asc(eventPerformer.id)]

/** The Org's Event with `shortCode`'s Performers in order, or undefined when it has no such Event. */
export async function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<PerformerRow[] | undefined> {
  const rows = await db
    .select({ performer: performerFields })
    .from(event)
    .leftJoin(
      eventPerformer,
      and(eq(eventPerformer.eventId, event.id), eq(eventPerformer.organizationId, orgId)),
    )
    .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
    .orderBy(...listOrder)
  return rows.length ? rows.flatMap(({ performer }) => performer ?? []) : undefined
}

const summaryFields = {
  id: eventPerformer.id,
  kind: eventPerformer.kind,
  name: eventPerformer.name,
  headline: eventPerformer.headline,
  company: eventPerformer.company,
  photoKey: eventPerformer.photoKey,
} as const

/** A Performer without their bio, as the public Event page and the picker list them. */
export type PerformerSummaryRow = RowOf<typeof summaryFields>

/** The Performers of the Published or Cancelled Event with `shortCode`, in any Org, in order. */
export function listOfPublished(db: Db, shortCode: string): Promise<PerformerSummaryRow[]> {
  return db
    .select(summaryFields)
    .from(eventPerformer)
    .innerJoin(
      event,
      and(
        eq(event.id, eventPerformer.eventId),
        eq(event.organizationId, eventPerformer.organizationId),
      ),
    )
    .where(and(eq(event.shortCode, shortCode), isPublic))
    .orderBy(...listOrder)
}

/** The Performers of the Org's Draft with `shortCode` as its public page will list them. */
export function listOfDraft(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<PerformerSummaryRow[]> {
  return db
    .select(summaryFields)
    .from(eventPerformer)
    .innerJoin(event, and(eq(event.id, eventPerformer.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(eventPerformer.organizationId, orgId),
        eq(event.shortCode, shortCode),
        eq(event.status, 'draft'),
      ),
    )
    .orderBy(...listOrder)
}

const publicPageFields = { ...summaryFields, bio: eventPerformer.bio } as const

const eventOfPerformerFields = {
  id: event.id,
  organizationId: event.organizationId,
  title: event.title,
  shortCode: event.shortCode,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
} as const

export type PublishedPerformerRow = {
  performer: RowOf<typeof publicPageFields>
  performerId: string
  event: RowOf<typeof eventOfPerformerFields>
}

/** The Performer `id` of the Published or Cancelled Event with `shortCode`, in any Org. */
export async function findOfPublished(
  db: Db,
  shortCode: string,
  id: string,
): Promise<PublishedPerformerRow | undefined> {
  const [found] = await db
    .select({
      performer: publicPageFields,
      performerId: eventPerformer.performerId,
      event: eventOfPerformerFields,
    })
    .from(eventPerformer)
    .innerJoin(
      event,
      and(
        eq(event.id, eventPerformer.eventId),
        eq(event.organizationId, eventPerformer.organizationId),
      ),
    )
    .where(and(eq(event.shortCode, shortCode), eq(eventPerformer.id, id), isPublic))
  return found
}

const otherEventFields = {
  title: event.title,
  shortCode: event.shortCode,
  startsAt: event.startsAt,
  timeZone: event.timeZone,
} as const

/** The Org's Published Events with a copy of `performerId`, but for the Event `eventId`, latest start first. */
export function listOtherPublishedEvents(
  db: Db,
  orgId: string,
  performerId: string,
  eventId: string,
): Promise<RowOf<typeof otherEventFields>[]> {
  return db
    .select(otherEventFields)
    .from(eventPerformer)
    .innerJoin(event, and(eq(event.id, eventPerformer.eventId), eq(event.organizationId, orgId)))
    .where(
      and(
        eq(eventPerformer.organizationId, orgId),
        eq(eventPerformer.performerId, performerId),
        ne(event.id, eventId),
        eq(event.status, 'published'),
      ),
    )
    .orderBy(desc(event.startsAt), desc(event.id))
}

/** The Org's Performers named like `text` and not on the Event `eventId`, each as most recently added. */
export async function listMatching(
  db: Db,
  orgId: string,
  eventId: string,
  text: string,
  { cursor, limit }: PageRequest,
): Promise<Page<PerformerSummaryRow>> {
  const ofOrg = eq(eventPerformer.organizationId, orgId)
  const alreadyAdded = db
    .select({ performerId: eventPerformer.performerId })
    .from(eventPerformer)
    .where(and(ofOrg, eq(eventPerformer.eventId, eventId)))
  const latest = db
    .selectDistinctOn([eventPerformer.performerId], summaryFields)
    .from(eventPerformer)
    .where(and(ofOrg, notInArray(eventPerformer.performerId, alreadyAdded)))
    .orderBy(eventPerformer.performerId, desc(eventPerformer.createdAt), desc(eventPerformer.id))
    .as('latest')
  const { sortValue, after, orderBy } = pageOrder(latest.name, latest.id, 'asc')
  const rows = await db
    .select({
      id: latest.id,
      kind: latest.kind,
      name: latest.name,
      headline: latest.headline,
      company: latest.company,
      photoKey: latest.photoKey,
      sortValue,
    })
    .from(latest)
    .where(and(contains(latest.name, text), after(cursor)))
    .orderBy(...orderBy)
    .limit(limit + 1)
  return toPage(rows, limit)
}

/** The Performer `id` of any of the Org's Events, with the `performerId` their copies share. */
export async function findOfOrg(
  db: Db,
  orgId: string,
  id: string,
): Promise<(PerformerRow & { performerId: string }) | undefined> {
  const [found] = await db
    .select({ ...performerFields, performerId: eventPerformer.performerId })
    .from(eventPerformer)
    .where(and(eq(eventPerformer.organizationId, orgId), eq(eventPerformer.id, id)))
  return found
}

export async function isOnEvent(
  tx: EventTx,
  of: LockedEvent,
  performerId: string,
): Promise<boolean> {
  const [found] = await tx
    .select({ id: eventPerformer.id })
    .from(eventPerformer)
    .where(and(underEvent(of, eventPerformer), eq(eventPerformer.performerId, performerId)))
  return Boolean(found)
}

/** The ids of the Performers on the Event now. */
export async function idsOnEvent(tx: EventTx, of: LockedEvent): Promise<Set<string>> {
  const rows = await tx
    .select({ id: eventPerformer.id })
    .from(eventPerformer)
    .where(underEvent(of, eventPerformer))
  return new Set(rows.map(({ id }) => id))
}

/** Adds the Performer at the end of the Event's list. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  values: PerformerValues & { id: string; performerId: string; photoKey?: string | null },
): Promise<PerformerRow> {
  const [inserted] = await tx
    .insert(eventPerformer)
    .values({
      ...values,
      organizationId: of.organizationId,
      eventId: of.id,
      position: sql`(select coalesce(max(${eventPerformer.position}) + 1, 0)
        from ${eventPerformer} where ${underEvent(of, eventPerformer)})`,
    })
    .returning(performerFields)
  if (!inserted) throw new Error(`Performer ${values.id} was not inserted`)
  return inserted
}

const thePerformer = (of: LockedEvent, id: string): SQL | undefined =>
  and(underEvent(of, eventPerformer), eq(eventPerformer.id, id))

export async function find(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<PerformerRow | undefined> {
  const [found] = await tx.select(performerFields).from(eventPerformer).where(thePerformer(of, id))
  return found
}

export async function update(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
  values: PerformerValues | Pick<PerformerRow, 'photoKey'>,
): Promise<PerformerRow | undefined> {
  const [updated] = await tx
    .update(eventPerformer)
    .set({ ...values, version: sql`${eventPerformer.version} + 1` })
    .where(and(thePerformer(of, id), eq(eventPerformer.version, version)))
    .returning(performerFields)
  return updated
}

/** Puts the Event's Performers in the order of `ids`, which must hold each of them once. */
export async function reorder(tx: EventTx, of: LockedEvent, ids: string[]): Promise<void> {
  await tx
    .update(eventPerformer)
    .set({ position: sql`array_position(${sql.param(ids)}::text[], ${eventPerformer.id}) - 1` })
    .where(underEvent(of, eventPerformer))
}

export async function remove(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
): Promise<void> {
  await tx
    .delete(eventPerformer)
    .where(and(thePerformer(of, id), eq(eventPerformer.version, version)))
}
