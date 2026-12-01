import { and, asc, desc, eq, gt, lt, ne, or, type SQL, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import type { EventTx, LockedEvent, RowOf } from './event.repository.ts'
import { event, order, registration, ticketType } from './event.schema.ts'

/** Joins a Registration to its Event, within its Org. */
const ofItsEvent: SQL | undefined = and(
  eq(event.id, registration.eventId),
  eq(event.organizationId, registration.organizationId),
)

const registrationFields = {
  id: registration.id,
  personId: registration.personId,
  ticketTypeId: registration.ticketTypeId,
  status: registration.status,
} as const

/** A Registration as its writes decide on it. */
export type RegistrationRow = RowOf<typeof registrationFields>

const ofTheEvent = (of: LockedEvent): SQL | undefined =>
  and(eq(registration.organizationId, of.organizationId), eq(registration.eventId, of.id))

/** The Person's active Registration for the Event, or undefined. */
export async function findActive(
  tx: EventTx,
  of: LockedEvent,
  personId: string,
): Promise<RegistrationRow | undefined> {
  const [found] = await tx
    .select(registrationFields)
    .from(registration)
    .where(
      and(ofTheEvent(of), eq(registration.personId, personId), eq(registration.status, 'active')),
    )
  return found
}

/** The Event's Registration `id`, active or not, or undefined. */
export async function findById(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<RegistrationRow | undefined> {
  const [found] = await tx
    .select(registrationFields)
    .from(registration)
    .where(and(ofTheEvent(of), eq(registration.id, id)))
  return found
}

/** What registering for an Event decides on. */
type RegisterState = {
  registered: boolean
  ticketType: Pick<
    typeof ticketType.$inferSelect,
    'priceCents' | 'vatRateBp' | 'capacity' | 'registeredCount'
  > | null
}

/**
 * The Event's Ticket Type `ticketTypeId`, null when it has none, and whether
 * the Person's Registration for the Event is active.
 */
export async function findRegisterState(
  tx: EventTx,
  of: LockedEvent,
  ticketTypeId: string,
  personId: string,
): Promise<RegisterState> {
  const [state] = await tx
    .select({
      registered: sql<boolean>`exists (select 1 from ${registration} where ${and(
        ofTheEvent(of),
        eq(registration.personId, personId),
        eq(registration.status, 'active'),
      )})`,
      ticketType: {
        priceCents: ticketType.priceCents,
        vatRateBp: ticketType.vatRateBp,
        capacity: ticketType.capacity,
        registeredCount: ticketType.registeredCount,
      },
    })
    .from(event)
    .leftJoin(
      ticketType,
      and(
        eq(ticketType.organizationId, event.organizationId),
        eq(ticketType.eventId, event.id),
        eq(ticketType.id, ticketTypeId),
      ),
    )
    .where(and(eq(event.organizationId, of.organizationId), eq(event.id, of.id)))
  if (!state) throw new Error(`Locked Event ${of.id} is missing`)
  return state
}

/**
 * Registers the Person for the Event on its Ticket Type `ticket`, with a new
 * Registration in a new completed Order in the Event's currency. The
 * Registration keeps the Ticket Type's price, VAT rate and `vatAmountCents`.
 */
export async function register(
  tx: EventTx,
  of: LockedEvent,
  ticket: { id: string; priceCents: number; vatRateBp: number },
  personId: string,
  ids: { registrationId: string; orderId: string },
  vatAmountCents: number,
): Promise<void> {
  const { organizationId, id: eventId } = of
  await tx
    .update(ticketType)
    .set({ registeredCount: sql`${ticketType.registeredCount} + 1` })
    .where(
      and(
        eq(ticketType.organizationId, organizationId),
        eq(ticketType.eventId, eventId),
        eq(ticketType.id, ticket.id),
      ),
    )
  // Its one Registration's price is its total.
  await tx.insert(order).values({
    id: ids.orderId,
    organizationId,
    eventId,
    personId,
    totalCents: ticket.priceCents,
    currency: of.currency,
    status: 'completed',
  })
  await tx.insert(registration).values({
    id: ids.registrationId,
    organizationId,
    eventId,
    ticketTypeId: ticket.id,
    orderId: ids.orderId,
    personId,
    priceCents: ticket.priceCents,
    vatRateBp: ticket.vatRateBp,
    vatAmountCents,
  })
}

/** Cancels the Event's Registration `which` as `cancelledBy`, and frees its place. */
export async function cancel(
  tx: EventTx,
  of: LockedEvent,
  which: Pick<RegistrationRow, 'id' | 'ticketTypeId'>,
  cancelledBy: string,
): Promise<void> {
  await tx
    .update(registration)
    .set({ status: 'cancelled', cancelledAt: sql`now()`, cancelledBy })
    .where(and(ofTheEvent(of), eq(registration.id, which.id)))
  await tx
    .update(ticketType)
    .set({ registeredCount: sql`${ticketType.registeredCount} - 1` })
    .where(
      and(
        eq(ticketType.organizationId, of.organizationId),
        eq(ticketType.eventId, of.id),
        eq(ticketType.id, which.ticketTypeId),
      ),
    )
}

const listedFields = {
  title: event.title,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  timeZone: event.timeZone,
  shortCode: event.shortCode,
} as const

/** An Event as "Your Events" lists it, and as the email for a cancelled Registration names it. */
export type ListedEventRow = RowOf<typeof listedFields>

/** The Event with `shortCode`'s join link, if the Person's Registration for it is active. */
export async function findActiveRegistration(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<{ onlineUrl: string | null } | undefined> {
  const [found] = await db
    .select({ onlineUrl: event.onlineUrl })
    .from(registration)
    .innerJoin(event, ofItsEvent)
    .where(
      and(
        eq(event.shortCode, shortCode),
        eq(registration.personId, personId),
        eq(registration.status, 'active'),
      ),
    )
  return found
}

/**
 * The Events the Person has an active Registration for, in any Org, that
 * haven't ended and aren't cancelled, soonest first.
 */
export function listActiveOfPerson(db: Db, personId: string): Promise<ListedEventRow[]> {
  return db
    .select(listedFields)
    .from(registration)
    .innerJoin(event, ofItsEvent)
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
} as const

type AttendeeRow = RowOf<typeof attendeeFields>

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
    .innerJoin(event, ofItsEvent)
    .where(and(scope, eq(event.shortCode, shortCode), after(cursor, scope)))
    .orderBy(desc(registration.createdAt), desc(registration.id))
    .limit(limit + 1)
  return toPage(rows, limit)
}
