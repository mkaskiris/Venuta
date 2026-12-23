import { and, type Column, eq, exists, isNotNull, type SQL, sql } from 'drizzle-orm'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import {
  type EventTx,
  isPublic,
  type LockedEvent,
  type RowOf,
  underEvent,
} from './event.repository.ts'
import { agendaSession, event, eventSpeaker, sessionSpeaker } from './event.schema.ts'

/** What an owner or admin sets on a Session, as stored. */
export type SessionValues = Pick<
  typeof agendaSession.$inferInsert,
  'title' | 'description' | 'day' | 'startsAt' | 'endsAt' | 'room'
>

/** Postgres reads a `time` with seconds; the forms and the date rules take `HH:mm`. */
const toMinute = (
  column: typeof agendaSession.startsAt | typeof agendaSession.endsAt,
): SQL<string> => sql<string>`to_char(${column}, 'HH24:MI')`

const sessionColumn = (column: Column): SQL => qualified(agendaSession, column)
const speakerColumn = (column: Column): SQL => qualified(eventSpeaker, column)
const pickColumn = (column: Column): SQL => qualified(sessionSpeaker, column)

const publicFields = {
  id: agendaSession.id,
  title: agendaSession.title,
  description: agendaSession.description,
  day: agendaSession.day,
  startsAt: toMinute(agendaSession.startsAt),
  endsAt: toMinute(agendaSession.endsAt),
  room: agendaSession.room,
  /** In the order they were picked. */
  speakers: sql<{ id: string; name: string }[]>`(select coalesce(
      json_agg(json_build_object('id', ${speakerColumn(eventSpeaker.id)},
        'name', ${speakerColumn(eventSpeaker.name)}) order by ${pickColumn(sessionSpeaker.position)}),
      '[]')
    from ${sessionSpeaker} inner join ${eventSpeaker}
      on ${speakerColumn(eventSpeaker.id)} = ${pickColumn(sessionSpeaker.eventSpeakerId)}
      and ${speakerColumn(eventSpeaker.organizationId)} = ${pickColumn(sessionSpeaker.organizationId)}
    where ${pickColumn(sessionSpeaker.sessionId)} = ${sessionColumn(agendaSession.id)}
      and ${pickColumn(sessionSpeaker.organizationId)} = ${sessionColumn(agendaSession.organizationId)})`,
} as const

export type PublicSessionRow = RowOf<typeof publicFields>

const sessionFields = { ...publicFields, version: agendaSession.version } as const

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

/**
 * The Sessions of the Published or Cancelled Event with `shortCode`, in any Org, only those of
 * its Speaker `speakerId` when given. None while its agenda is hidden.
 */
export function listOfPublished(
  db: Db,
  shortCode: string,
  speakerId?: string,
): Promise<PublicSessionRow[]> {
  const theirs =
    speakerId === undefined
      ? undefined
      : exists(
          db
            .select({ id: sessionSpeaker.sessionId })
            .from(sessionSpeaker)
            .where(
              and(
                eq(sessionSpeaker.sessionId, agendaSession.id),
                eq(sessionSpeaker.organizationId, agendaSession.organizationId),
                eq(sessionSpeaker.eventSpeakerId, speakerId),
              ),
            ),
        )
  return listShown(db, and(eq(event.shortCode, shortCode), isPublic, theirs))
}

/** The Sessions of the Org's Draft with `shortCode` as its public page will list them. */
export function listOfDraft(db: Db, orgId: string, shortCode: string): Promise<PublicSessionRow[]> {
  return listShown(
    db,
    and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode), eq(event.status, 'draft')),
  )
}

const theSession = (of: LockedEvent, id: string): SQL | undefined =>
  and(underEvent(of, agendaSession), eq(agendaSession.id, id))

export async function findVersion(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<number | undefined> {
  const [found] = await tx
    .select({ version: agendaSession.version })
    .from(agendaSession)
    .where(theSession(of, id))
  return found?.version
}

/** Adds the Session with `speakerIds`, in that order. */
export async function insert(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  values: SessionValues,
  speakerIds: string[],
): Promise<SessionRow> {
  await tx
    .insert(agendaSession)
    .values({ ...values, id, organizationId: of.organizationId, eventId: of.id })
  await insertSpeakers(tx, of, id, speakerIds)
  return read(tx, of, id)
}

/** Changes the Session at `version` and replaces its Speakers with `speakerIds`, in that order. */
export async function update(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  version: number,
  values: SessionValues,
  speakerIds: string[],
): Promise<SessionRow | undefined> {
  const [updated] = await tx
    .update(agendaSession)
    .set({ ...values, version: sql`${agendaSession.version} + 1` })
    .where(and(theSession(of, id), eq(agendaSession.version, version)))
    .returning({ id: agendaSession.id })
  if (!updated) return undefined
  await tx
    .delete(sessionSpeaker)
    .where(and(underEvent(of, sessionSpeaker), eq(sessionSpeaker.sessionId, id)))
  await insertSpeakers(tx, of, id, speakerIds)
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

async function insertSpeakers(
  tx: EventTx,
  of: LockedEvent,
  sessionId: string,
  speakerIds: string[],
): Promise<void> {
  if (!speakerIds.length) return
  await tx.insert(sessionSpeaker).values(
    speakerIds.map((eventSpeakerId, position) => ({
      organizationId: of.organizationId,
      eventId: of.id,
      sessionId,
      eventSpeakerId,
      position,
    })),
  )
}

async function read(tx: EventTx, of: LockedEvent, id: string): Promise<SessionRow> {
  const [found] = await tx.select(sessionFields).from(agendaSession).where(theSession(of, id))
  if (!found) throw new Error(`Session ${id} was not written`)
  return found
}
