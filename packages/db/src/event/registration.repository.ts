import {
  and,
  asc,
  type Column,
  count,
  desc,
  eq,
  gt,
  inArray,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, toPage } from '../paging.ts'
import {
  type EventTx,
  hasRoom,
  type LockedEvent,
  type RowOf,
  underEvent,
} from './event.repository.ts'
import { event, order, payment, refund, registration, ticketType } from './event.schema.ts'

/** Joins a Registration to its Event, within its Org. */
const joinItsEvent: SQL | undefined = and(
  eq(event.id, registration.eventId),
  eq(event.organizationId, registration.organizationId),
)

const registrationFields = {
  id: registration.id,
  personId: registration.personId,
  ticketTypeId: registration.ticketTypeId,
  status: registration.status,
  priceCents: registration.priceCents,
} as const

type RegistrationRow = RowOf<typeof registrationFields>

const activeRegistrationOf = (of: LockedEvent, personId: string): SQL | undefined =>
  and(
    underEvent(of, registration),
    eq(registration.personId, personId),
    eq(registration.status, 'active'),
  )

export async function findActive(
  tx: EventTx,
  of: LockedEvent,
  personId: string,
): Promise<RegistrationRow | undefined> {
  const [found] = await tx
    .select(registrationFields)
    .from(registration)
    .where(activeRegistrationOf(of, personId))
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
    .where(and(underEvent(of, registration), eq(registration.id, id)))
  return found
}

/** What registering for an Event decides on. */
type RegisterState = {
  registered: boolean
  ticketType: Pick<typeof ticketType.$inferSelect, 'name' | 'priceCents' | 'vatRateBp'> | null
}

/**
 * The Event's Ticket Type `ticketTypeId`, null when it has none, and whether
 * the Person or their email already holds a place at the Event.
 */
export async function findRegisterState(
  tx: EventTx,
  of: LockedEvent,
  ticketTypeId: string,
  attendee: { id: string; email: string },
): Promise<RegisterState> {
  const [state] = await tx
    .select({
      // Match both partial unique indexes, including a named ticket awaiting claim.
      registered: sql<boolean>`exists (select 1 from ${registration} where ${and(
        underEvent(of, registration),
        or(eq(registration.personId, attendee.id), eq(registration.attendeeEmail, attendee.email)),
        inArray(registration.status, ['pending', 'active']),
      )})`,
      ticketType: {
        name: ticketType.name,
        priceCents: ticketType.priceCents,
        vatRateBp: ticketType.vatRateBp,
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
    .where(underEvent(of, { organizationId: event.organizationId, eventId: event.id }))
  if (!state) throw new Error(`Locked Event ${of.id} is missing`)
  return state
}

/**
 * Takes a place on the Ticket Type, if it has room, through a new Order: a
 * free one completed and its Registration active; a paid one pending, with a
 * pending `payment` on the Org's Stripe account, its Registration holding the
 * place until it is paid. False, writing nothing, when the Ticket Type is full.
 */
export async function register(
  tx: EventTx,
  of: LockedEvent,
  ticket: { id: string; priceCents: number; vatRateBp: number },
  attendee: { id: string; name: string; email: string },
  ids: { registrationId: string; orderId: string },
  vatAmountCents: number,
  paid?: { paymentId: string; accountId: string; acceptedTermsUrl: string | null },
): Promise<boolean> {
  const { organizationId, id: eventId } = of
  const counted = await tx
    .update(ticketType)
    .set({ registeredCount: sql`${ticketType.registeredCount} + 1` })
    .where(and(underEvent(of, ticketType), eq(ticketType.id, ticket.id), hasRoom))
    .returning({ id: ticketType.id })
  if (!counted.length) return false
  // Its one Registration's price is its total.
  await tx.insert(order).values({
    id: ids.orderId,
    organizationId,
    eventId,
    personId: attendee.id,
    totalCents: ticket.priceCents,
    currency: of.currency,
    status: paid ? 'pending' : 'completed',
    acceptedTermsUrl: paid?.acceptedTermsUrl ?? null,
  })
  await tx.insert(registration).values({
    id: ids.registrationId,
    organizationId,
    eventId,
    ticketTypeId: ticket.id,
    orderId: ids.orderId,
    personId: attendee.id,
    attendeeName: attendee.name,
    attendeeEmail: attendee.email,
    status: paid ? 'pending' : 'active',
    priceCents: ticket.priceCents,
    vatRateBp: ticket.vatRateBp,
    vatAmountCents,
  })
  if (paid) {
    await tx.insert(payment).values({
      id: paid.paymentId,
      organizationId,
      orderId: ids.orderId,
      provider: 'stripe',
      providerAccountId: paid.accountId,
      amountCents: ticket.priceCents,
      currency: of.currency,
      status: 'pending',
    })
  }
  return true
}

/** Cancels the Registration and frees its place; throws when it is already cancelled, so a place is freed once. */
export async function cancel(
  tx: EventTx,
  of: LockedEvent,
  which: Pick<RegistrationRow, 'id' | 'ticketTypeId'>,
  cancelledBy: string,
): Promise<void> {
  const cancelled = await tx
    .update(registration)
    .set({ status: 'cancelled', cancelledAt: sql`now()`, cancelledBy })
    .where(
      and(
        underEvent(of, registration),
        eq(registration.id, which.id),
        ne(registration.status, 'cancelled'),
      ),
    )
    .returning({ id: registration.id })
  if (!cancelled.length) throw new Error(`Registration ${which.id} is already cancelled`)
  await tx
    .update(ticketType)
    .set({ registeredCount: sql`${ticketType.registeredCount} - 1` })
    .where(and(underEvent(of, ticketType), eq(ticketType.id, which.ticketTypeId)))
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

/**
 * The Person's pending or active Registration, falling back to a cancelled one
 * only to distinguish a cancellation from never registering.
 */
export async function findCurrentRegistration(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<
  | (Pick<RegistrationRow, 'id' | 'status' | 'priceCents'> & {
      invoiceId: string | null
      onlineUrl: string | null
      orgId: string
    })
  | undefined
> {
  const [found] = await db
    .select({
      id: registration.id,
      status: registration.status,
      invoiceId: payment.providerInvoiceId,
      onlineUrl: event.onlineUrl,
      orgId: event.organizationId,
      priceCents: registration.priceCents,
    })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .leftJoin(
      payment,
      and(
        eq(payment.organizationId, registration.organizationId),
        eq(payment.orderId, registration.orderId),
      ),
    )
    .where(and(eq(event.shortCode, shortCode), eq(registration.personId, personId)))
    .orderBy(asc(eq(registration.status, 'cancelled')))
    .limit(1)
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
    .innerJoin(event, joinItsEvent)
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
  attendeeName: registration.attendeeName,
  attendeeEmail: registration.attendeeEmail,
  status: registration.status,
  priceCents: registration.priceCents,
  createdAt: registration.createdAt,
} as const

/**
 * `payment` is null unless the provider took one for the Registration's Order.
 * `refundedCents` sums its succeeded refunds and `refundFailed` says whether
 * one failed; both are null while it has no refunds.
 */
type AttendeeRow = RowOf<typeof attendeeFields> & {
  payment: {
    accountId: string
    paymentId: string | null
    amountCents: number
    refundedCents: number | null
    refundFailed: boolean | null
    invoiceId: string | null
  } | null
}

/** The sum of the payment `of`'s succeeded refunds, within its Org; null while it has none. */
function succeededRefundCents(of: { organizationId: Column; id: Column }): SQL<number | null> {
  return sql<number | null>`(select sum(${refund.amountCents}) from ${refund} where ${and(
    eq(refund.organizationId, of.organizationId),
    eq(refund.paymentId, of.id),
    eq(refund.status, 'succeeded'),
  )})`.mapWith(Number)
}

/**
 * How many of the Org's cancelled Registrations for the Event in the same
 * query have a payment that succeeded and that succeeded refunds don't cover
 * yet; `paidOrderOf` in core calls each one "needs refund".
 */
function needsRefundCount(db: Db, orgId: string): SQL<number> {
  const needing = alias(registration, 'needing')
  const needingPayment = alias(payment, 'needing_payment')
  const counted = db
    .select({ count: count() })
    .from(needing)
    .innerJoin(
      needingPayment,
      and(
        eq(needingPayment.organizationId, needing.organizationId),
        eq(needingPayment.orderId, needing.orderId),
        eq(needingPayment.status, 'succeeded'),
      ),
    )
    .where(
      and(
        eq(needing.organizationId, orgId),
        eq(needing.eventId, event.id),
        eq(needing.status, 'cancelled'),
        lt(sql`coalesce(${succeededRefundCents(needingPayment)}, 0)`, needingPayment.amountCents),
      ),
    )
  return sql<number>`(${counted})`.mapWith(Number)
}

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

/**
 * The Registrations, pending, active and cancelled, for the Org's Event with
 * `shortCode`, newest first, each with its succeeded payment and its refunds,
 * and how many of the Event's paid Orders, on any page, still need a refund.
 */
export async function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  { cursor, limit }: PageRequest,
): Promise<Page<AttendeeRow> & { needsRefundCount: number }> {
  const scope = eq(registration.organizationId, orgId)
  const rows = await db
    .select({
      ...attendeeFields,
      payment: {
        accountId: payment.providerAccountId,
        paymentId: payment.providerPaymentId,
        amountCents: payment.amountCents,
        refundedCents: succeededRefundCents(payment),
        refundFailed: sql<
          boolean | null
        >`(select bool_or(${refund.status} = 'failed') from ${refund} where ${and(
          eq(refund.organizationId, payment.organizationId),
          eq(refund.paymentId, payment.id),
        )})`,
        invoiceId: payment.providerInvoiceId,
      },
      needsRefundCount: needsRefundCount(db, orgId),
    })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .leftJoin(
      payment,
      and(
        eq(payment.organizationId, registration.organizationId),
        eq(payment.orderId, registration.orderId),
        eq(payment.status, 'succeeded'),
      ),
    )
    .where(and(scope, eq(event.shortCode, shortCode), after(cursor, scope)))
    .orderBy(desc(registration.createdAt), desc(registration.id))
    .limit(limit + 1)
  const { items, nextCursor } = toPage(rows, limit)
  return {
    items: items.map(({ needsRefundCount: _, ...row }) => row),
    nextCursor,
    // Every row carries the Event's count; only an Event with no Registrations has an empty first page.
    needsRefundCount: rows[0]?.needsRefundCount ?? 0,
  }
}
