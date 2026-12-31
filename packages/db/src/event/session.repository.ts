import { and, type Column, eq, isNotNull, type SQL, sql } from 'drizzle-orm'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import {
  type EventTx,
  isPublic,
  type LockedEvent,
  type RowOf,
  underEvent,
} from './event.repository.ts'
import {
  agendaSession,
  event,
  eventPerformer,
  registration,
  sessionPerformer,
  sessionPlace,
} from './event.schema.ts'

/** What an owner or admin sets on a Session, as stored. */
export type SessionValues = Pick<
  typeof agendaSession.$inferInsert,
  'title' | 'description' | 'day' | 'startsAt' | 'endsAt' | 'room' | 'entry' | 'places'
>

/** Postgres reads a `time` with seconds; the forms and the date rules take `HH:mm`. */
export const toMinute = (
  column: typeof agendaSession.startsAt | typeof agendaSession.endsAt,
): SQL<string> => sql<string>`to_char(${column}, 'HH24:MI')`

export const sessionColumn = (column: Column): SQL => qualified(agendaSession, column)
const performerColumn = (column: Column): SQL => qualified(eventPerformer, column)
const pickColumn = (column: Column): SQL => qualified(sessionPerformer, column)

const publicFields = {
  id: agendaSession.id,
  title: agendaSession.title,
  description: agendaSession.description,
  day: agendaSession.day,
  startsAt: toMinute(agendaSession.startsAt),
  endsAt: toMinute(agendaSession.endsAt),
  room: agendaSession.room,
  /** In the order they were picked. */
  performers: sql<{ id: string; name: string }[]>`(select coalesce(
      json_agg(json_build_object('id', ${performerColumn(eventPerformer.id)},
        'name', ${performerColumn(eventPerformer.name)}) order by ${pickColumn(sessionPerformer.position)}),
      '[]')
    from ${sessionPerformer} inner join ${eventPerformer}
      on ${performerColumn(eventPerformer.id)} = ${pickColumn(sessionPerformer.eventPerformerId)}
      and ${performerColumn(eventPerformer.organizationId)} = ${pickColumn(sessionPerformer.organizationId)}
    where ${pickColumn(sessionPerformer.sessionId)} = ${sessionColumn(agendaSession.id)}
      and ${pickColumn(sessionPerformer.organizationId)} = ${sessionColumn(agendaSession.organizationId)})`,
} as const

export type PublicSessionRow = RowOf<typeof publicFields>

export const placeColumn = (column: Column): SQL => qualified(sessionPlace, column)
const registrationColumn = (column: Column): SQL => qualified(registration, column)

/** How many of the Session's places, each with its Registration, meet `condition`. */
function countPlaces(condition: SQL): SQL<number> {
  return sql<number>`(select count(*)::int
    from ${sessionPlace} inner join ${registration}
      on ${registrationColumn(registration.id)} = ${placeColumn(sessionPlace.registrationId)}
      and ${registrationColumn(registration.eventId)} = ${placeColumn(sessionPlace.eventId)}
      and ${registrationColumn(registration.organizationId)} = ${placeColumn(sessionPlace.organizationId)}
    where ${placeColumn(sessionPlace.sessionId)} = ${sessionColumn(agendaSession.id)}
      and ${placeColumn(sessionPlace.eventId)} = ${sessionColumn(agendaSession.eventId)}
      and ${placeColumn(sessionPlace.organizationId)} = ${sessionColumn(agendaSession.organizationId)}
      and ${condition})`
}

export const placeFields = {
  entry: agendaSession.entry,
  places: agendaSession.places,
  /** The pending and active Registrations with a place in it. A cancelled one keeps its row. */
  chosenCount: countPlaces(
    sql`${registrationColumn(registration.status)} in ('pending', 'active')`,
  ),
} as const

const sessionFields = {
  ...publicFields,
  ...placeFields,
  checkedInCount: countPlaces(
    sql`${registrationColumn(registration.status)} = 'active' and ${placeColumn(sessionPlace.checkedInAt)} is not null`,
  ),
  version: agendaSession.version,
} as const

/** A Session as its Event's workspace shows it. */
export type SessionRow = RowOf<typeof sessionFields>

/** The Org's Event with `shortCode`'s Sessions in no order, or undefined when it has no such Event. */
export async function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<SessionRow[] | undefined> {
  const [found] = await db
    .select({ id: event.id })
    .from(event)
    .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
  if (!found) return undefined
  return db
    .select(sessionFields)
    .from(agendaSession)
    .where(and(eq(agendaSession.organizationId, orgId), eq(agendaSession.eventId, found.id)))
}

/** The Sessions of the Events in `scope` that show their agenda, in no order. */
function listShown(db: Db, scope: SQL | undefined): Promise<PublicSessionRow[]> {
  return db
    .select(publicFields)
    .from(agendaSession)
    .innerJoin(
      event,
      and(
        eq(event.id, agendaSession.eventId),
        eq(event.organizationId, agendaSession.organizationId),
      ),
    )
    .where(and(isNotNull(event.agendaPublishedAt), scope))
}

/** The Sessions of the Published or Cancelled Event with `shortCode`, in any Org. */
export function listOfPublished(db: Db, shortCode: string): Promise<PublicSessionRow[]> {
  return listShown(db, and(eq(event.shortCode, shortCode), isPublic))
}

/** The Sessions of the Org's Draft with `shortCode` as its public page will list them. */
export function listOfDraft(db: Db, orgId: string, shortCode: string): Promise<PublicSessionRow[]> {
  return listShown(
    db,
    and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode), eq(event.status, 'draft')),
  )
}

export const theSession = (of: LockedEvent, id: string): SQL | undefined =>
  and(underEvent(of, agendaSession), eq(agendaSession.id, id))

const stateFields = {
  version: agendaSession.version,
  title: agendaSession.title,
  day: agendaSession.day,
  startsAt: toMinute(agendaSession.startsAt),
  endsAt: toMinute(agendaSession.endsAt),
  chosenCount: placeFields.chosenCount,
} as const

export async function findState(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<RowOf<typeof stateFields> | undefined> {
  const [found] = await tx.select(stateFields).from(agendaSession).where(theSession(of, id))
  return found
}

/** Adds the Session with `performerIds`, in that order. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  values: SessionValues,
  performerIds: string[],
): Promise<SessionRow> {
  await tx
    .insert(agendaSession)
    .values({ ...values, id, organizationId: of.organizationId, eventId: of.id })
  await insertPerformers(tx, of, id, performerIds)
  return read(tx, of, id)
}

/** Changes the Session at `version` and replaces its Performers with `performerIds`, in that order. */
export async function update(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
  values: SessionValues,
  performerIds: string[],
): Promise<SessionRow | undefined> {
  const [updated] = await tx
    .update(agendaSession)
    .set({ ...values, version: sql`${agendaSession.version} + 1` })
    .where(and(theSession(of, id), eq(agendaSession.version, version)))
    .returning({ id: agendaSession.id })
  if (!updated) return undefined
  await tx
    .delete(sessionPerformer)
    .where(and(underEvent(of, sessionPerformer), eq(sessionPerformer.sessionId, id)))
  await insertPerformers(tx, of, id, performerIds)
  return read(tx, of, id)
}

export async function remove(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
): Promise<void> {
  await tx.delete(agendaSession).where(and(theSession(of, id), eq(agendaSession.version, version)))
}

async function insertPerformers(
  tx: EventTx,
  of: LockedEvent,
  sessionId: string,
  performerIds: string[],
): Promise<void> {
  if (!performerIds.length) return
  await tx.insert(sessionPerformer).values(
    performerIds.map((eventPerformerId, position) => ({
      organizationId: of.organizationId,
      eventId: of.id,
      sessionId,
      eventPerformerId,
      position,
    })),
  )
}

async function read(tx: EventTx, of: LockedEvent, id: string): Promise<SessionRow> {
  const [found] = await tx.select(sessionFields).from(agendaSession).where(theSession(of, id))
  if (!found) throw new Error(`Session ${id} was not written`)
  return found
}
