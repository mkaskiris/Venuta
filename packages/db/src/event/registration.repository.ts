import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  sql,
  TransactionRollbackError,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import { fail, ok, type Result } from '../result.ts'
import type { RowOf } from './event.repository.ts'
import { event, registration, ticketType } from './event.schema.ts'

const registeredEventFields = {
  id: event.id,
  title: event.title,
  description: event.description,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  venueName: event.venueName,
  venueAddress: event.venueAddress,
  onlineUrl: event.onlineUrl,
  shortCode: event.shortCode,
} as const

/** The Event a Person just registered for. */
export type RegisteredEventRow = RowOf<typeof registeredEventFields>

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * Holds the Event with `shortCode` until the transaction ends, so a change to
 * its status waits rather than reading Registrations that aren't committed
 * (docs/adr/0005). Exclusive, not `share`: it also queues register and cancel,
 * which otherwise lock the Ticket Type and Registration in opposite orders.
 */
async function lockEvent(tx: Tx, shortCode: string): Promise<void> {
  await tx
    .select({ id: event.id })
    .from(event)
    .where(eq(event.shortCode, shortCode))
    .for('no key update')
}

/**
 * Registers the Person for the Event with `shortCode` with a new Registration,
 * in one transaction. Returns undefined,
 * writing nothing, when there is no such Event, it isn't Published, it has
 * started or it is full; ALREADY_REGISTERED when the Person's Registration is active.
 */
export async function register(
  db: Db,
  shortCode: string,
  personId: string,
  registrationId: string,
): Promise<Result<RegisteredEventRow, 'ALREADY_REGISTERED'> | undefined> {
  try {
    return await db.transaction(async (tx) => {
      await lockEvent(tx, shortCode)
      const first = alias(ticketType, 'first_ticket_type')
      // Takes the place in one statement, so two registrations can't both take the last one (docs/adr/0005).
      const [place] = await tx
        .update(ticketType)
        .set({ registeredCount: sql`${ticketType.registeredCount} + 1` })
        .from(event)
        .where(
          and(
            eq(event.shortCode, shortCode),
            eq(ticketType.eventId, event.id),
            eq(ticketType.organizationId, event.organizationId),
            // An Event has one Ticket Type until Ticket Types can be chosen: its first.
            eq(
              ticketType.id,
              tx
                .select({ id: first.id })
                .from(first)
                .where(
                  and(eq(first.organizationId, event.organizationId), eq(first.eventId, event.id)),
                )
                .orderBy(asc(first.createdAt), asc(first.id))
                .limit(1),
            ),
            eq(event.status, 'published'),
            gt(event.startsAt, sql`now()`),
            or(isNull(ticketType.capacity), lt(ticketType.registeredCount, ticketType.capacity)),
          ),
        )
        .returning({
          ...registeredEventFields,
          organizationId: ticketType.organizationId,
          ticketTypeId: ticketType.id,
        })
      if (!place) return undefined
      const { organizationId, ticketTypeId, ...registeredEvent } = place
      const [registered] = await tx
        .insert(registration)
        .values({
          id: registrationId,
          organizationId,
          eventId: place.id,
          ticketTypeId,
          personId,
        })
        .onConflictDoNothing({
          target: [registration.eventId, registration.personId],
          where: sql`${registration.status} = 'active'`,
        })
        .returning({ id: registration.id })
      // Their Registration is active already: give the place back.
      if (!registered) tx.rollback()
      return ok(registeredEvent)
    })
  } catch (error) {
    if (error instanceof TransactionRollbackError) return fail('ALREADY_REGISTERED')
    throw error
  }
}

const cancelledEventFields = {
  title: event.title,
  startsAt: event.startsAt,
  timeZone: event.timeZone,
  shortCode: event.shortCode,
} as const

/** The Event of a cancelled Registration, for the email that tells its attendee. */
export type CancelledEventRow = RowOf<typeof cancelledEventFields>

/** A cancelled Registration's Person and Event. */
type Cancelled = { personId: string; event: CancelledEventRow }

/**
 * Cancels the active Registration that `which` picks at the Event with
 * `shortCode`, as `cancelledBy`, and frees its place, in one transaction, if
 * the Event hasn't started. Undefined, changing nothing, when no row matched.
 */
function cancelWhere(
  db: Db,
  shortCode: string,
  which: SQL | undefined,
  cancelledBy: string,
): Promise<Cancelled | undefined> {
  return db.transaction(async (tx) => {
    await lockEvent(tx, shortCode)
    // Guarded on status, so of two cancels at once only one frees the place (docs/adr/0005).
    const [cancelled] = await tx
      .update(registration)
      .set({ status: 'cancelled', cancelledAt: sql`now()`, cancelledBy })
      .from(event)
      .where(
        and(
          eq(event.shortCode, shortCode),
          eq(registration.eventId, event.id),
          eq(registration.organizationId, event.organizationId),
          which,
          eq(registration.status, 'active'),
          gt(event.startsAt, sql`now()`),
        ),
      )
      .returning({
        ...cancelledEventFields,
        personId: registration.personId,
        organizationId: registration.organizationId,
        ticketTypeId: registration.ticketTypeId,
      })
    if (!cancelled) return undefined
    const { organizationId, ticketTypeId, personId, ...cancelledEvent } = cancelled
    await tx
      .update(ticketType)
      .set({ registeredCount: sql`${ticketType.registeredCount} - 1` })
      .where(and(eq(ticketType.organizationId, organizationId), eq(ticketType.id, ticketTypeId)))
    return { personId, event: cancelledEvent }
  })
}

/**
 * Cancels the Person's own active Registration for the Event with `shortCode`
 * (see `cancelWhere`). Returns whether it did.
 */
export async function cancel(db: Db, shortCode: string, personId: string): Promise<boolean> {
  return Boolean(await cancelWhere(db, shortCode, eq(registration.personId, personId), personId))
}

const stateFields = {
  status: event.status,
  started: sql<boolean>`${event.startsAt} <= now()`,
  registered: sql<boolean>`${registration.id} is not null`,
} as const

/** The Event as registering for it sees it, and whether the Person's Registration is active. */
type RegistrationState = RowOf<typeof stateFields>

/**
 * The state of the Event with `shortCode` for the Person, or undefined when
 * there is no such Event or the Person can't see it: it isn't Published and
 * they aren't registered. Read after a guarded write refused, to say why.
 */
export async function findRegistrationState(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<RegistrationState | undefined> {
  const [state] = await db
    .select(stateFields)
    .from(event)
    .leftJoin(
      registration,
      and(
        eq(registration.eventId, event.id),
        eq(registration.organizationId, event.organizationId),
        eq(registration.personId, personId),
        eq(registration.status, 'active'),
      ),
    )
    .where(
      and(
        eq(event.shortCode, shortCode),
        or(eq(event.status, 'published'), isNotNull(registration.id)),
      ),
    )
  return state
}

/** The Event with `shortCode`'s join link, if the Person's Registration for it is active. */
export async function findActiveRegistration(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<{ onlineUrl: string | null } | undefined> {
  const [found] = await db
    .select({ onlineUrl: event.onlineUrl })
    .from(registration)
    .innerJoin(
      event,
      and(
        eq(event.id, registration.eventId),
        eq(event.organizationId, registration.organizationId),
      ),
    )
    .where(
      and(
        eq(event.shortCode, shortCode),
        eq(registration.personId, personId),
        eq(registration.status, 'active'),
      ),
    )
  return found
}

const listedFields = {
  title: event.title,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  shortCode: event.shortCode,
} as const

/** An Event as "Your Events" lists it. */
type RegisteredListRow = RowOf<typeof listedFields>

/**
 * The Events the Person has an active Registration for, in any Org, that
 * haven't ended and aren't cancelled, soonest first.
 */
export function listActiveOfPerson(db: Db, personId: string): Promise<RegisteredListRow[]> {
  return db
    .select(listedFields)
    .from(registration)
    .innerJoin(
      event,
      and(
        eq(event.id, registration.eventId),
        eq(event.organizationId, registration.organizationId),
      ),
    )
    .where(
      and(
        eq(registration.personId, personId),
        eq(registration.status, 'active'),
        gt(event.endsAt, sql`now()`),
        ne(event.status, 'cancelled'),
      ),
    )
    .orderBy(asc(event.startsAt), asc(event.id))
}

const attendeeFields = {
  id: registration.id,
  personId: registration.personId,
  status: registration.status,
  createdAt: registration.createdAt,
  cancelledBy: registration.cancelledBy,
} as const

/** A Registration as the Event's attendee list shows it. */
export type AttendeeRow = RowOf<typeof attendeeFields>

/**
 * Rows after the Registration `cursor` in newest-first order, among the rows
 * `scope` allows. A cursor outside the scope matches nothing, so it ends the
 * list instead of reaching into another Org's rows.
 */
function after(cursor: string | undefined, scope: SQL | undefined): SQL | undefined {
  if (!cursor) return undefined
  const at = sql`(select ${registration.createdAt} from ${registration} where ${and(eq(registration.id, cursor), scope)})`
  return or(
    lt(registration.createdAt, at),
    and(eq(registration.createdAt, at), lt(registration.id, cursor)),
  )
}

/** The Registrations, active and cancelled, for the Org's Event with `shortCode`, newest first. */
export async function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  { cursor, limit }: PageRequest,
): Promise<Page<AttendeeRow>> {
  const scope = eq(registration.organizationId, orgId)
  const rows = await db
    .select(attendeeFields)
    .from(registration)
    .innerJoin(
      event,
      and(
        eq(event.id, registration.eventId),
        eq(event.organizationId, registration.organizationId),
      ),
    )
    .where(and(scope, eq(event.shortCode, shortCode), after(cursor, scope)))
    .orderBy(desc(registration.createdAt), desc(registration.id))
    .limit(limit + 1)
  return toPage(rows, limit)
}

/**
 * Cancels the Org's active Registration `registrationId` at its Event with
 * `shortCode`, as the organizer `organizerId` (see `cancelWhere`).
 */
export function cancelById(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  organizerId: string,
): Promise<Cancelled | undefined> {
  const which = and(eq(registration.organizationId, orgId), eq(registration.id, registrationId))
  return cancelWhere(db, shortCode, which, organizerId)
}

/**
 * Whether the Org's Registration `registrationId` at its Event with
 * `shortCode` is active, or undefined when there is no such Registration.
 * Read after a guarded write refused, to say why.
 */
export async function findOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
): Promise<{ active: boolean } | undefined> {
  const [found] = await db
    .select({ active: sql<boolean>`${registration.status} = 'active'` })
    .from(registration)
    .innerJoin(
      event,
      and(
        eq(event.id, registration.eventId),
        eq(event.organizationId, registration.organizationId),
      ),
    )
    .where(
      and(
        eq(registration.organizationId, orgId),
        eq(registration.id, registrationId),
        eq(event.shortCode, shortCode),
      ),
    )
  return found
}
