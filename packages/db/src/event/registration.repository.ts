import {
  and,
  asc,
  type Column,
  count,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  not,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { qualified } from '../columns.ts'
import type { Db } from '../index.ts'
import { type Page, type PageRequest, pageOrder, toPage } from '../paging.ts'
import { contains } from '../search.ts'
import { checkedIn, checkedInAnywhere } from './checked-in.ts'
import { type EventTx, type LockedEvent, type RowOf, underEvent } from './event.repository.ts'
import {
  agendaSession,
  event,
  order,
  payment,
  refund,
  registration,
  registrationAnswer,
  sessionPlace,
  ticketType,
} from './event.schema.ts'
import { admittedDays } from './ticket-type.repository.ts'

/** Joins a Registration to its Event, within its Org. */
export const joinItsEvent: SQL | undefined = and(
  eq(event.id, registration.eventId),
  eq(event.organizationId, registration.organizationId),
)

export const joinItsOrder: SQL | undefined = and(
  eq(order.organizationId, registration.organizationId),
  eq(order.eventId, registration.eventId),
  eq(order.id, registration.orderId),
)

/** Joins a Registration to its Ticket Type, within its Org's Event. */
export const joinItsTicketType: SQL | undefined = and(
  eq(ticketType.organizationId, registration.organizationId),
  eq(ticketType.eventId, registration.eventId),
  eq(ticketType.id, registration.ticketTypeId),
)

const registrationFields = {
  id: registration.id,
  personId: registration.personId,
  ticketTypeId: registration.ticketTypeId,
  status: registration.status,
  priceCents: registration.priceCents,
} as const

type RegistrationRow = RowOf<typeof registrationFields>

const holderFields = {
  id: registration.id,
  personId: registration.personId,
  attendeeEmail: registration.attendeeEmail,
  buyerId: order.personId,
  priceCents: registration.priceCents,
} as const

export type TicketHolder = RowOf<typeof holderFields>

export function activeTicketHolders(tx: EventTx, of: LockedEvent): Promise<TicketHolder[]> {
  return tx
    .select(holderFields)
    .from(registration)
    .innerJoin(order, joinItsOrder)
    .where(and(underEvent(of, registration), eq(registration.status, 'active')))
}

export function pendingBuyers(tx: EventTx, of: LockedEvent): Promise<{ id: string }[]> {
  return tx
    .selectDistinct({ id: order.personId })
    .from(registration)
    .innerJoin(order, joinItsOrder)
    .where(
      and(
        underEvent(of, registration),
        eq(registration.status, 'pending'),
        eq(order.status, 'pending'),
      ),
    )
}

/** Whether any of the Event's active tickets has been checked in, at the entrance or a Session. */
export async function hasCheckIns(tx: EventTx, of: LockedEvent): Promise<boolean> {
  const [found] = await tx
    .select({ id: registration.id })
    .from(registration)
    .where(and(underEvent(of, registration), eq(registration.status, 'active'), checkedInAnywhere))
    .limit(1)
  return Boolean(found)
}

/** A fresh admission code, for each change of a ticket's holder, so earlier copies stop working. */
const newCheckInToken: SQL = sql`gen_random_uuid()`

/** The Event's Registration `id`, active or not, with its Order's Buyer, or undefined. */
export async function findTicket(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<
  | (TicketHolder & Pick<RegistrationRow, 'status' | 'ticketTypeId'> & { checkedIn: boolean })
  | undefined
> {
  const [found] = await tx
    .select({
      ...holderFields,
      status: registration.status,
      ticketTypeId: registration.ticketTypeId,
      checkedIn: checkedInAnywhere,
    })
    .from(registration)
    .innerJoin(order, joinItsOrder)
    .where(and(underEvent(of, registration), eq(registration.id, id)))
  return found
}

const checkInFields = {
  id: registration.id,
  status: registration.status,
  version: registration.version,
  checkedInAt: registration.checkedInAt,
  attendeeName: registration.attendeeName,
  /** Whether it was checked in at the entrance or at a Session. */
  checkedIn: checkedInAnywhere,
  admits: ticketType.admits,
  days: admittedDays,
} as const

export type CheckInRow = RowOf<typeof checkInFields>

/** The Event's Registration `id`, active or not, with its Check-ins, Attendee's name and what it admits to, or undefined. */
export async function findCheckIn(
  tx: EventTx,
  of: LockedEvent,
  id: string,
): Promise<CheckInRow | undefined> {
  const [found] = await tx
    .select(checkInFields)
    .from(registration)
    .innerJoin(ticketType, joinItsTicketType)
    .where(and(underEvent(of, registration), eq(registration.id, id)))
  return found
}

/**
 * The Event's Registration whose code is `token` now, active or not, with who holds it, its
 * Buyer and its Ticket Type, or undefined. `token` must be a UUID.
 */
export async function findCheckInByToken(
  tx: EventTx,
  of: LockedEvent,
  token: string,
): Promise<
  | (CheckInRow & {
      buyerId: string
      ticketType: string
    })
  | undefined
> {
  const [found] = await tx
    .select({
      ...checkInFields,
      buyerId: order.personId,
      ticketType: ticketType.name,
    })
    .from(registration)
    .innerJoin(order, joinItsOrder)
    .innerJoin(ticketType, joinItsTicketType)
    .where(and(underEvent(of, registration), eq(registration.checkInToken, token)))
    .catch(() => {
      // Drizzle includes all parameters in the error logged by oRPC, including the ticket code.
      throw new Error('Ticket code lookup failed')
    })
  return found
}

/**
 * Marks the active Registration checked in `at`, or clears its mark with null, from its
 * `version`, keeping its status and code. Throws when it moved under the Event lock.
 */
export async function setCheckedIn(
  tx: EventTx,
  of: LockedEvent,
  which: { id: string; version: number },
  at: Date | null,
): Promise<number> {
  const [marked] = await tx
    .update(registration)
    .set({ checkedInAt: at, version: sql`${registration.version} + 1` })
    .where(
      and(
        underEvent(of, registration),
        eq(registration.id, which.id),
        eq(registration.version, which.version),
        eq(registration.status, 'active'),
        at ? isNull(registration.checkedInAt) : isNotNull(registration.checkedInAt),
      ),
    )
    .returning({ version: registration.version })
  if (!marked) throw new Error(`Registration ${which.id} changed under the Event lock`)
  return marked.version
}

/**
 * Moves the active Registration on from its `version` for a change to its Sessions or a Check-in at
 * one, also once it is checked in. Throws when the version moved under the lock.
 */
export async function raiseVersion(
  tx: EventTx,
  of: LockedEvent,
  which: { id: string; version: number },
): Promise<number> {
  const [raised] = await tx
    .update(registration)
    .set({ version: sql`${registration.version} + 1` })
    .where(
      and(
        underEvent(of, registration),
        eq(registration.id, which.id),
        eq(registration.version, which.version),
        eq(registration.status, 'active'),
      ),
    )
    .returning({ version: registration.version })
  if (!raised) throw new Error(`Registration ${which.id} changed under the Event lock`)
  return raised.version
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

const live: SQL = inArray(registration.status, ['pending', 'active'])

const claimableBy = (verifiedEmail: string): SQL | undefined =>
  and(
    eq(registration.attendeeEmail, verifiedEmail),
    isNull(registration.personId),
    not(checkedInAnywhere),
    live,
  )

export function listUnclaimedEvents(
  db: Db,
  verifiedEmail: string,
): Promise<{ orgId: string; shortCode: string }[]> {
  return db
    .selectDistinct({ orgId: registration.organizationId, shortCode: event.shortCode })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .where(claimableBy(verifiedEmail))
}

export function claim(
  tx: EventTx,
  of: LockedEvent,
  verifiedEmail: string,
  personId: string,
): Promise<Pick<typeof registration.$inferSelect, 'id' | 'status' | 'checkInToken'>[]> {
  return tx
    .update(registration)
    .set({ personId, checkInToken: newCheckInToken })
    .where(and(underEvent(of, registration), claimableBy(verifiedEmail)))
    .returning({
      id: registration.id,
      status: registration.status,
      checkInToken: registration.checkInToken,
    })
}

const editFields = {
  id: registration.id,
  personId: registration.personId,
  status: registration.status,
  attendeeEmail: registration.attendeeEmail,
  attendeeEmailChanges: registration.attendeeEmailChanges,
  version: registration.version,
  checkedIn: checkedInAnywhere,
  days: admittedDays,
} as const

/** The Event's Registration `id` that `personId` bought or claimed, or undefined. */
export async function findOfPerson(
  tx: EventTx,
  of: LockedEvent,
  id: string,
  personId: string,
): Promise<RowOf<typeof editFields> | undefined> {
  const [found] = await tx
    .select(editFields)
    .from(registration)
    .innerJoin(order, joinItsOrder)
    .innerJoin(ticketType, joinItsTicketType)
    .where(
      and(
        underEvent(of, registration),
        eq(registration.id, id),
        or(eq(order.personId, personId), eq(registration.personId, personId)),
      ),
    )
  return found
}

/**
 * Moves the Registration on from its `version` for an edit of its details. `attendee`, unless left
 * out, renames its Attendee. Its `holder`, unless left out, says whose the ticket now is: linked to
 * `personId` when set, and `emailChanged` counts an email change and gives the ticket a new code.
 * Throws when the version moved under the lock.
 */
export async function edit(
  tx: EventTx,
  of: LockedEvent,
  which: { id: string; version: number },
  attendee?: {
    name: string
    holder?: { email: string; personId: string | null; emailChanged: boolean }
  },
): Promise<Pick<typeof registration.$inferSelect, 'version' | 'checkInToken'>> {
  const holder = attendee?.holder
  const [edited] = await tx
    .update(registration)
    .set({
      attendeeName: attendee?.name,
      attendeeEmail: holder?.email,
      personId: holder?.personId,
      attendeeEmailChanges: holder?.emailChanged
        ? sql`${registration.attendeeEmailChanges} + 1`
        : undefined,
      checkInToken: holder?.emailChanged ? newCheckInToken : undefined,
      version: sql`${registration.version} + 1`,
    })
    .where(
      and(
        underEvent(of, registration),
        eq(registration.id, which.id),
        eq(registration.version, which.version),
        not(checkedInAnywhere),
      ),
    )
    .returning({ version: registration.version, checkInToken: registration.checkInToken })
  if (!edited) throw new Error(`Registration ${which.id} changed under the Event lock`)
  return edited
}

const pendingOrderOf = (buyerId: string): SQL | undefined =>
  and(eq(order.personId, buyerId), eq(order.status, 'pending'), eq(registration.status, 'pending'))

type RegisterState = {
  /** The Buyer's live tickets: those linked to them, and those they `bought`. */
  existing: { orderId: string; status: RegistrationRow['status']; bought: boolean }[]
  types: (Pick<
    typeof ticketType.$inferSelect,
    | 'id'
    | 'name'
    | 'look'
    | 'priceCents'
    | 'vatRateBp'
    | 'capacity'
    | 'registeredCount'
    | 'salesStartAt'
    | 'salesEndAt'
  > & { days: number[] | null })[]
}

export async function findRegisterState(
  tx: EventTx,
  of: LockedEvent,
  ticketTypeIds: string[],
  buyerId: string,
): Promise<RegisterState> {
  const existing = await tx
    .select({
      orderId: registration.orderId,
      status: registration.status,
      bought: sql<boolean>`${order.personId} = ${buyerId}`,
    })
    .from(registration)
    .innerJoin(order, joinItsOrder)
    .where(
      and(
        underEvent(of, registration),
        or(eq(registration.personId, buyerId), eq(order.personId, buyerId)),
        live,
      ),
    )
  const types = await tx
    .select({
      id: ticketType.id,
      name: ticketType.name,
      look: ticketType.look,
      priceCents: ticketType.priceCents,
      vatRateBp: ticketType.vatRateBp,
      capacity: ticketType.capacity,
      registeredCount: ticketType.registeredCount,
      salesStartAt: ticketType.salesStartAt,
      salesEndAt: ticketType.salesEndAt,
      days: admittedDays,
    })
    .from(ticketType)
    .where(and(underEvent(of, ticketType), inArray(ticketType.id, ticketTypeIds)))
  return { existing, types }
}

/** All quantities have been checked together under the Event lock. A failed guard must roll back the transaction. */
export async function register(
  tx: EventTx,
  of: LockedEvent,
  lines: {
    id: string
    registrations: {
      id: string
      attendee: { id: string | null; name: string; email: string } | null
    }[]
    priceCents: number
    vatRateBp: number
    vatAmountCents: number
    promoCodeId: string | null
  }[],
  buyerId: string,
  orderId: string,
  paid?: { paymentId: string; accountId: string; acceptedTermsUrl: string | null },
): Promise<void> {
  const { organizationId, id: eventId } = of
  for (const line of lines) {
    const next = sql`${ticketType.registeredCount} + ${line.registrations.length}`
    const [counted] = await tx
      .update(ticketType)
      .set({ registeredCount: next })
      .where(
        and(
          underEvent(of, ticketType),
          eq(ticketType.id, line.id),
          or(isNull(ticketType.capacity), gte(ticketType.capacity, next)),
        ),
      )
      .returning({ id: ticketType.id })
    if (!counted) throw new Error(`Ticket Type ${line.id} changed under the Event lock`)
  }
  const totalCents = lines.reduce(
    (total, line) => total + line.registrations.length * line.priceCents,
    0,
  )
  await tx.insert(order).values({
    id: orderId,
    organizationId,
    eventId,
    personId: buyerId,
    totalCents,
    currency: of.currency,
    status: paid ? 'pending' : 'completed',
    acceptedTermsUrl: paid?.acceptedTermsUrl ?? null,
    // Not now(), when the transaction began: a Buyer's Orders are numbered as they got the lock.
    createdAt: sql`clock_timestamp()`,
  })
  await tx.insert(registration).values(
    lines.flatMap((line) =>
      line.registrations.map(({ id, attendee }) => ({
        id,
        organizationId,
        eventId,
        ticketTypeId: line.id,
        orderId,
        personId: attendee?.id ?? null,
        attendeeName: attendee?.name ?? null,
        attendeeEmail: attendee?.email ?? null,
        status: paid ? ('pending' as const) : ('active' as const),
        priceCents: line.priceCents,
        vatRateBp: line.vatRateBp,
        vatAmountCents: line.vatAmountCents,
        promoCodeId: line.promoCodeId,
      })),
    ),
  )
  if (paid) {
    await tx.insert(payment).values({
      id: paid.paymentId,
      organizationId,
      orderId,
      provider: 'stripe',
      providerAccountId: paid.accountId,
      amountCents: totalCents,
      currency: of.currency,
      status: 'pending',
    })
  }
}

/**
 * Cancels the Registration and frees its place; throws when it is already cancelled, so a
 * place is freed once, or checked in.
 */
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
        not(checkedInAnywhere),
      ),
    )
    .returning({ id: registration.id })
  if (!cancelled.length)
    throw new Error(`Registration ${which.id} is already cancelled or checked in`)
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

/** An Event as My tickets lists it, and as the email for a cancelled Registration names it. */
export type ListedEventRow = RowOf<typeof listedFields>

/** Public page flags. A Buyer can have active tickets for others alongside a pending Order. */
export async function findCurrentRegistration(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<
  | {
      registered: boolean
      paid: boolean
      hasTickets: boolean
      buysAgain: boolean
      paymentPending: boolean
      canResumeCheckout: boolean
      cancelled: boolean
    }
  | undefined
> {
  const held = eq(registration.personId, personId)
  const active = eq(registration.status, 'active')
  const [found] = await db
    .select({
      registered: sql<boolean>`bool_or(coalesce(${held}, false) and ${active})`,
      paid: sql<boolean>`bool_or(coalesce(${held}, false) and ${active} and ${registration.priceCents} > 0)`,
      hasTickets: sql<boolean>`bool_or(${order.status} = 'completed')`,
      buysAgain: sql<boolean>`bool_or(${active})`,
      paymentPending: sql<boolean>`bool_or(${registration.status} = 'pending')`,
      canResumeCheckout: sql<boolean>`bool_or(${pendingOrderOf(personId)})`,
      cancelled: sql<boolean>`bool_or(coalesce(${held}, false) and ${registration.status} = 'cancelled' and ${order.status} = 'completed')`,
    })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .innerJoin(order, joinItsOrder)
    .where(
      and(
        eq(event.shortCode, shortCode),
        or(eq(registration.personId, personId), eq(order.personId, personId)),
      ),
    )
    .groupBy(event.id)
  return found
}

/** Without a return address, only an outstanding Checkout matters. */
export async function findCheckoutOrder(
  db: Db,
  shortCode: string,
  buyerId: string,
  orderId?: string,
): Promise<(Pick<typeof order.$inferSelect, 'id' | 'status'> & { orgId: string }) | null> {
  const [found] = await db
    .select({ id: order.id, status: order.status, orgId: order.organizationId })
    .from(registration)
    .innerJoin(order, joinItsOrder)
    .innerJoin(event, joinItsEvent)
    .where(
      and(
        eq(event.shortCode, shortCode),
        eq(order.personId, buyerId),
        orderId ? eq(order.id, orderId) : undefined,
        or(orderId ? ne(order.status, 'pending') : undefined, pendingOrderOf(buyerId)),
      ),
    )
    .limit(1)
  return found ?? null
}

type PersonalStatus = 'attending' | 'others' | 'pending' | 'ticket_cancelled' | 'cancelled'

/**
 * One `shortCode` is that Event, ended or not.
 * An ended Event is in the `collection` when it took place and the Person holds an active ticket
 * for it, and else in `otherPast`.
 */
type PersonalSection = 'upcoming' | 'collection' | 'otherPast' | { shortCode: string }

export async function listOfPerson(
  db: Db,
  personId: string,
  { section, cursor, limit }: PageRequest & { section: PersonalSection },
): Promise<
  Page<
    ListedEventRow &
      Pick<
        typeof event.$inferSelect,
        'id' | 'organizationId' | 'coverKey' | 'bannerKey' | 'venueName' | 'venueAddress'
      > & {
        status: PersonalStatus
        ticketType: string
        look: typeof ticketType.$inferSelect.look
        days: number[] | null
      }
  >
> {
  const past = section === 'collection' || section === 'otherPast'
  const one = typeof section === 'object' ? section.shortCode : undefined
  const active = eq(registration.status, 'active')
  const held = eq(registration.personId, personId)
  const scope = and(
    inArray(event.status, ['published', 'cancelled']),
    one !== undefined
      ? eq(event.shortCode, one)
      : past
        ? lte(event.endsAt, sql`now()`)
        : gt(event.endsAt, sql`now()`),
    or(
      and(eq(order.status, 'completed'), or(held, eq(order.personId, personId))),
      section === 'upcoming' || one !== undefined ? pendingOrderOf(personId) : undefined,
    ),
  )
  const status = sql<PersonalStatus>`case
      when ${event.status} = 'cancelled' then 'cancelled'
      when bool_or(${active} and ${held}) then 'attending'
      when bool_or(${active}) then 'others'
      when bool_or(${registration.status} = 'pending') then 'pending'
      else 'ticket_cancelled' end`
  // The Person's own ticket, or else the first of their Orders, as `listVisibleTickets` orders them.
  const inFront = sql`${active} desc, ${registration.status} = 'pending' desc, coalesce(${held}, false) desc, ${order.createdAt}, ${order.id}, ${registration.id}`
  const { sortValue, after, orderBy } = pageOrder(event.startsAt, event.id, past ? 'desc' : 'asc')
  const rows = await db
    .select({
      ...listedFields,
      id: event.id,
      organizationId: event.organizationId,
      coverKey: event.coverKey,
      bannerKey: event.bannerKey,
      venueName: event.venueName,
      venueAddress: event.venueAddress,
      ticketType: sql<string>`(array_agg(${ticketType.name} order by ${inFront}))[1]`,
      look: sql<
        typeof ticketType.$inferSelect.look
      >`(array_agg(${ticketType.look} order by ${inFront}))[1]`,
      days: sql<number[] | null>`(jsonb_agg(${admittedDays} order by ${inFront}))->0`,
      status,
      sortValue,
    })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .innerJoin(order, joinItsOrder)
    .innerJoin(ticketType, joinItsTicketType)
    .where(and(scope, after(cursor)))
    .groupBy(event.id)
    .having(
      past
        ? section === 'collection'
          ? eq(status, 'attending')
          : ne(status, 'attending')
        : undefined,
    )
    .orderBy(...orderBy)
    .limit(limit + 1)
  return toPage(rows, limit)
}

/** Whoever claimed a Registration holds it, or else its Order's Buyer: its QR code, details and answers. */
export const heldBy = (personId: string): SQL =>
  sql`coalesce(${registration.personId}, ${order.personId}) = ${personId}`

const ticketFields = {
  cancelled: sql<boolean>`${registration.status} = 'cancelled'`,
  attendeeName: registration.attendeeName,
  id: registration.id,
  ticketType: ticketType.name,
  look: ticketType.look,
  days: admittedDays,
  priceCents: registration.priceCents,
  claimed: sql<boolean>`${registration.personId} is not null`,
  checkedIn: checkedInAnywhere,
} as const

export const claimedBy = (personId: string): SQL<boolean> =>
  sql<boolean>`coalesce(${registration.personId} = ${personId}, false)`

/**
 * `register` gives an Order's tickets ascending ids in the order they were bought. Unlike a name
 * or a claim, an id never changes, so the ticket emailed as "Ticket 4" stays the fourth.
 */
const asBought: SQL = asc(registration.id)

/** Cancelled tickets count too, so the numbers on a PDF that was sent never change. */
const numberFields: { number: SQL<number>; orderNumber: SQL<number> } = (() => {
  const upTo = alias(registration, 'up_to')
  const earlier = alias(order, 'earlier')
  return {
    number: sql<number>`(select count(*)::int from ${registration} as ${upTo}
      where ${upTo.organizationId} = ${registration.organizationId}
        and ${upTo.orderId} = ${registration.orderId}
        and ${upTo.id} <= ${registration.id})`,
    orderNumber: sql<number>`(select count(*)::int from ${order} as ${earlier}
      where ${earlier.organizationId} = ${order.organizationId}
        and ${earlier.eventId} = ${order.eventId}
        and ${earlier.personId} = ${order.personId}
        and ${earlier.status} = 'completed'
        and (${earlier.createdAt}, ${earlier.id}) <= (${order.createdAt}, ${order.id}))`,
  }
})()

const orderTicketFields = {
  id: registration.id,
  attendeeName: registration.attendeeName,
  attendeeEmail: registration.attendeeEmail,
  ticketTypeId: ticketType.id,
  ticketType: ticketType.name,
  look: ticketType.look,
  days: admittedDays,
  ...numberFields,
} as const

/** The active tickets of `buyerId`'s Order, as they were bought. */
export function listOfOrder(
  tx: EventTx,
  of: LockedEvent,
  orderId: string,
  buyerId: string,
): Promise<(RowOf<typeof orderTicketFields> & { own: boolean })[]> {
  return tx
    .select({ ...orderTicketFields, own: claimedBy(buyerId) })
    .from(registration)
    .innerJoin(order, joinItsOrder)
    .innerJoin(ticketType, joinItsTicketType)
    .where(
      and(
        underEvent(of, registration),
        eq(registration.orderId, orderId),
        eq(registration.status, 'active'),
      ),
    )
    .orderBy(asBought)
}

/**
 * Buyers see their whole Orders. Other Attendees see only their own ticket.
 * `details`, with its email, is set on an active ticket that they claimed, or that they bought and
 * nobody has claimed.
 * `number`, `orderNumber`, `paidCents` and `refundedCents` are for the Buyer only.
 */
export async function listVisibleTickets(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<
  (RowOf<typeof ticketFields> & {
    orderId: string | null
    number: number | null
    orderNumber: number | null
    orgId: string
    joinLink: string | null
    invoiced: boolean
    paidCents: number | null
    refundedCents: number | null
    own: boolean
    details: { version: number; email: string | null } | null
  })[]
> {
  const bought = eq(order.personId, personId)
  const claimed = eq(registration.personId, personId)
  const active = eq(registration.status, 'active')
  const rows = await db
    .select({
      ...ticketFields,
      orgId: event.organizationId,
      joinLink: sql<string | null>`case when ${active} and ${claimed} then ${event.onlineUrl} end`,
      invoiced: sql<boolean>`${bought} and ${payment.providerInvoiceId} is not null`,
      paidCents: sql<
        number | null
      >`case when ${bought} and ${payment.status} = 'succeeded' then ${payment.amountCents} end`.mapWith(
        Number,
      ),
      refundedCents: sql<
        number | null
      >`case when ${bought} then ${succeededRefundCents(payment)} end`.mapWith(Number),
      orderId: sql<string | null>`case when ${bought} then ${registration.orderId} end`,
      number: sql<number | null>`case when ${bought} then ${numberFields.number} end`,
      orderNumber: sql<number | null>`case when ${bought} then ${numberFields.orderNumber} end`,
      own: claimedBy(personId),
      held: sql<boolean>`${active} and ${heldBy(personId)}`,
      attendeeEmail: registration.attendeeEmail,
      version: registration.version,
    })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .innerJoin(order, joinItsOrder)
    .innerJoin(ticketType, joinItsTicketType)
    .leftJoin(
      payment,
      and(
        eq(payment.organizationId, registration.organizationId),
        eq(payment.orderId, registration.orderId),
      ),
    )
    .where(and(eq(event.shortCode, shortCode), or(bought, claimed), eq(order.status, 'completed')))
    .orderBy(asc(order.createdAt), asc(order.id), asBought)
  return rows.map(({ held, attendeeEmail, version, ...ticket }) => ({
    ...ticket,
    details: held ? { version, email: attendeeEmail } : null,
  }))
}

const codeFields = {
  id: registration.id,
  checkInToken: registration.checkInToken,
  event: { status: event.status, endsAt: event.endsAt, onlineUrl: event.onlineUrl },
} as const

type TicketCodeRow = Pick<typeof registration.$inferSelect, 'id' | 'checkInToken'> & {
  event: RowOf<typeof codeFields.event>
}

/**
 * The active seats whose QR code `personId` may show: those linked to them, and the unclaimed
 * ones of their Orders. Each carries its Event's state, to decide whether it admits Check-ins.
 */
export function listTicketCodes(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<TicketCodeRow[]> {
  return db
    .select(codeFields)
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .innerJoin(order, joinItsOrder)
    .where(and(eq(event.shortCode, shortCode), eq(registration.status, 'active'), heldBy(personId)))
}

const heldEventFields = {
  id: event.id,
  title: event.title,
  description: event.description,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  version: event.version,
  shortCode: event.shortCode,
  venueName: event.venueName,
  venueAddress: event.venueAddress,
  onlineUrl: event.onlineUrl,
} as const

/** The Published Event that hasn't ended for which `personId` has an active seat linked to them. */
export async function findHeldEvent(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<RowOf<typeof heldEventFields> | undefined> {
  const [held] = await db
    .select(heldEventFields)
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .where(
      and(
        eq(event.shortCode, shortCode),
        eq(event.status, 'published'),
        gt(event.endsAt, sql`now()`),
        eq(registration.personId, personId),
        eq(registration.status, 'active'),
      ),
    )
    .limit(1)
  return held
}

/** Active seats addressed to this recipient, limited to the Order's Registrations. */
export function ticketsForEmail(
  db: Db,
  of: { organizationId: string; id: string },
  buyerId: string,
  ids: string[],
  guestEmail: string | null,
): Promise<(TicketCodeRow & Pick<TicketHolder, 'personId' | 'attendeeEmail'>)[]> {
  return db
    .select({
      ...codeFields,
      personId: registration.personId,
      attendeeEmail: registration.attendeeEmail,
    })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .innerJoin(order, joinItsOrder)
    .where(
      and(
        eq(registration.organizationId, of.organizationId),
        eq(registration.eventId, of.id),
        eq(order.personId, buyerId),
        inArray(registration.id, ids),
        eq(registration.status, 'active'),
        // Reassignment supersedes the initial invitation even if the address changes back.
        eq(registration.attendeeEmailChanges, 0),
        guestEmail === null
          ? or(eq(registration.personId, buyerId), isNull(registration.attendeeEmail))
          : eq(registration.attendeeEmail, guestEmail),
      ),
    )
}

const emailedEventFields = {
  ...codeFields.event,
  title: event.title,
  shortCode: event.shortCode,
  startsAt: event.startsAt,
  timeZone: event.timeZone,
  venueName: event.venueName,
  venueAddress: event.venueAddress,
  coverKey: event.coverKey,
} as const

/** Match the exact holder change, even if the address has since changed away and back. */
export async function changedTicketForEmail(
  db: Db,
  change: Pick<
    typeof registration.$inferSelect,
    'organizationId' | 'eventId' | 'id' | 'checkInToken'
  > & { email: string },
): Promise<
  | {
      ticketType: string
      look: typeof ticketType.$inferSelect.look
      days: number[] | null
      attendeeName: string | null
      event: RowOf<typeof emailedEventFields>
    }
  | undefined
> {
  const [seat] = await db
    .select({
      ticketType: ticketType.name,
      look: ticketType.look,
      days: admittedDays,
      attendeeName: registration.attendeeName,
      event: emailedEventFields,
    })
    .from(registration)
    .innerJoin(event, joinItsEvent)
    .innerJoin(ticketType, joinItsTicketType)
    .where(
      and(
        eq(registration.organizationId, change.organizationId),
        eq(registration.eventId, change.eventId),
        eq(registration.id, change.id),
        eq(registration.status, 'active'),
        eq(registration.attendeeEmail, change.email),
        eq(registration.checkInToken, change.checkInToken),
      ),
    )
  return seat
}

const attendeeFields = {
  ...holderFields,
  ticketType: ticketType.name,
  look: ticketType.look,
  attendeeName: registration.attendeeName,
  status: registration.status,
  createdAt: registration.createdAt,
  checkedInAt: registration.checkedInAt,
  /** The titles of the Sessions it was checked in at, in agenda order. */
  sessionCheckIns: sql<string[]>`array(select ${qualified(agendaSession, agendaSession.title)}
    from ${sessionPlace} inner join ${agendaSession}
      on ${qualified(agendaSession, agendaSession.organizationId)} = ${qualified(sessionPlace, sessionPlace.organizationId)}
      and ${qualified(agendaSession, agendaSession.eventId)} = ${qualified(sessionPlace, sessionPlace.eventId)}
      and ${qualified(agendaSession, agendaSession.id)} = ${qualified(sessionPlace, sessionPlace.sessionId)}
    where ${qualified(sessionPlace, sessionPlace.organizationId)} = ${registration.organizationId}
      and ${qualified(sessionPlace, sessionPlace.eventId)} = ${registration.eventId}
      and ${qualified(sessionPlace, sessionPlace.registrationId)} = ${registration.id}
      and ${qualified(sessionPlace, sessionPlace.checkedInAt)} is not null
    order by ${qualified(agendaSession, agendaSession.day)}, ${qualified(agendaSession, agendaSession.startsAt)}, ${qualified(agendaSession, agendaSession.title)})`,
  version: registration.version,
} as const

/**
 * `checkedInAtSession` is when it was checked in at the Session the list is of; null without one.
 * `payment` is null for a free Registration or an unpaid Order.
 * `refundedCents` sums its succeeded refunds and `refundFailed` says whether
 * one failed; both are null while it has no refunds. `cancelledCents` sums the
 * prices of its Order's cancelled Registrations.
 */
type AttendeeRow = RowOf<typeof attendeeFields> & {
  checkedInAtSession: Date | null
  payment: {
    accountId: string
    paymentId: string | null
    amountCents: number
    refundedCents: number | null
    refundFailed: boolean | null
    cancelledCents: number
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

/** The sum of the prices of the payment `of`'s Order's cancelled Registrations, within its Org. */
function cancelledCents(db: Db, of: { organizationId: Column; orderId: Column }): SQL<number> {
  const cancelled = alias(registration, 'cancelled')
  const summed = db
    .select({ cents: sql`coalesce(sum(${cancelled.priceCents}), 0)` })
    .from(cancelled)
    .where(
      and(
        eq(cancelled.organizationId, of.organizationId),
        eq(cancelled.orderId, of.orderId),
        eq(cancelled.status, 'cancelled'),
      ),
    )
  return sql<number>`(${summed})`.mapWith(Number)
}

/**
 * How many of the Org's Event's paid Orders need a refund: their succeeded refunds sum to
 * less than the prices of their cancelled Registrations.
 */
async function countNeedingRefund(db: Db, orgId: string, shortCode: string): Promise<number> {
  const [counted] = await db
    .select({ count: count() })
    .from(payment)
    .innerJoin(
      order,
      and(eq(order.organizationId, payment.organizationId), eq(order.id, payment.orderId)),
    )
    .innerJoin(
      event,
      and(eq(event.organizationId, order.organizationId), eq(event.id, order.eventId)),
    )
    .where(
      and(
        eq(payment.organizationId, orgId),
        eq(event.shortCode, shortCode),
        eq(payment.status, 'succeeded'),
        lt(sql`coalesce(${succeededRefundCents(payment)}, 0)`, cancelledCents(db, payment)),
      ),
    )
  return counted?.count ?? 0
}

/** The Persons who bought tickets for the Org's Event with `shortCode`. */
export async function listBuyerIdsOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ personId: order.personId })
    .from(order)
    .innerJoin(
      event,
      and(eq(event.organizationId, order.organizationId), eq(event.id, order.eventId)),
    )
    .where(and(eq(order.organizationId, orgId), eq(event.shortCode, shortCode)))
  return rows.map((row) => row.personId)
}

/**
 * Seats whose Attendee name or email contains `text`, or that one of `buyerIds` bought, among
 * active seats those checked in or not, and the active seats without an answer to the question
 * `unanswered`. With `sessionId`, the pending and active seats with a place in that Session, and
 * `attendance` is about their Check-in there.
 */
export type AttendeeFilter = {
  search?: { text: string; buyerIds: string[] } | undefined
  attendance?: 'checked_in' | 'not_checked_in' | undefined
  unanswered?: string | undefined
  sessionId?: string | undefined
}

function matching(
  db: Db,
  { search, attendance, unanswered, sessionId }: AttendeeFilter,
): SQL | undefined {
  const came = sessionId ? isNotNull(sessionPlace.checkedInAt) : checkedIn
  return and(
    searching(search),
    sessionId ? and(isNotNull(sessionPlace.sessionId), live) : undefined,
    attendance || unanswered ? eq(registration.status, 'active') : undefined,
    attendance && (attendance === 'checked_in' ? came : not(came)),
    unanswered
      ? notExists(
          db
            .select({ id: registrationAnswer.id })
            .from(registrationAnswer)
            .where(
              and(
                eq(registrationAnswer.organizationId, registration.organizationId),
                eq(registrationAnswer.registrationId, registration.id),
                eq(registrationAnswer.questionId, unanswered),
              ),
            ),
        )
      : undefined,
  )
}

function searching(filter: AttendeeFilter['search']): SQL | undefined {
  if (!filter) return undefined
  return or(
    contains(registration.attendeeName, filter.text),
    contains(registration.attendeeEmail, filter.text),
    filter.buyerIds.length ? inArray(order.personId, filter.buyerIds) : undefined,
  )
}

/**
 * The Registrations, pending, active and cancelled, for the Org's Event with
 * `shortCode` that match `filter`, newest first, each with its succeeded payment
 * and its refunds, and how many of the Event's paid Orders, on any page, still
 * need a refund.
 */
export async function listOfEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  { cursor, limit }: PageRequest,
  filter: AttendeeFilter = {},
): Promise<Page<AttendeeRow> & { needsRefundCount: number }> {
  const { sortValue, after, orderBy } = pageOrder(registration.createdAt, registration.id, 'desc')
  const [rows, needsRefundCount] = await Promise.all([
    db
      .select({
        ...attendeeFields,
        checkedInAtSession: sessionPlace.checkedInAt,
        sortValue,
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
          cancelledCents: cancelledCents(db, payment),
          invoiceId: payment.providerInvoiceId,
        },
      })
      .from(registration)
      .innerJoin(event, joinItsEvent)
      .innerJoin(order, joinItsOrder)
      .innerJoin(ticketType, joinItsTicketType)
      .leftJoin(
        payment,
        and(
          eq(payment.organizationId, registration.organizationId),
          eq(payment.orderId, registration.orderId),
          eq(payment.status, 'succeeded'),
          gt(registration.priceCents, 0),
        ),
      )
      .leftJoin(
        sessionPlace,
        filter.sessionId
          ? and(
              eq(sessionPlace.organizationId, registration.organizationId),
              eq(sessionPlace.eventId, registration.eventId),
              eq(sessionPlace.registrationId, registration.id),
              eq(sessionPlace.sessionId, filter.sessionId),
            )
          : sql`false`,
      )
      .where(
        and(
          eq(registration.organizationId, orgId),
          eq(event.shortCode, shortCode),
          matching(db, filter),
          after(cursor),
        ),
      )
      .orderBy(...orderBy)
      .limit(limit + 1),
    countNeedingRefund(db, orgId, shortCode),
  ])
  return { ...toPage(rows, limit), needsRefundCount }
}

/**
 * How many of the active seats at the Org's Event with `shortCode` are checked in at the entrance,
 * out of all of them; null when the Org has no such Event.
 */
export async function countAttendance(
  db: Db,
  orgId: string,
  shortCode: string,
): Promise<{ checkedIn: number; active: number } | null> {
  const active = eq(registration.status, 'active')
  const [counted] = await db
    .select({
      checkedIn: count(sql`case when ${and(active, checkedIn)} then 1 end`),
      active: count(sql`case when ${active} then 1 end`),
    })
    .from(event)
    .leftJoin(registration, joinItsEvent)
    .where(and(eq(event.organizationId, orgId), eq(event.shortCode, shortCode)))
    .groupBy(event.id)
  return counted ?? null
}
