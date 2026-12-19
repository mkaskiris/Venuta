import { type Db, fail, ok, type Result } from '@venuta/db'
import * as checkouts from '@venuta/db/event/checkout.repository'
import * as events from '@venuta/db/event/event.repository'
import {
  activeTicketHolders,
  hasCheckIns,
  type TicketHolder,
} from '@venuta/db/event/registration.repository'
import { hasPaid, listOfPublished } from '@venuta/db/event/ticket-type.repository'
import { findPersonsAsShown } from '../identity/index.ts'
import { findOrg } from '../organization/index.ts'
import type { PageInput } from '../page.ts'
import type { Payments } from '../payments/payments.ts'
import { currency } from './currency.ts'
import { changeOf, type EventChange } from './event-change.ts'
import type { EventLocation, ValidEventInput } from './event-input.ts'
import { type StatusTarget, statusBefore } from './event-status.ts'
import { quantityLimit } from './order-input.ts'
import { canTakePayments } from './payment-account.ts'
import { eventSlug, newShortCode } from './short-code.ts'

/** Tries before giving up on a free short code; a collision is already rare. */
const shortCodeTries = 5

/** Tries to cancel an Event before giving up; each retry is only for buyers who started a Checkout during the last. */
const cancelTries = 5

/** Checkouts expired at once, to stay well under Stripe's rate limit. */
const expireBatch = 10

/** The Ticket Type every new Event gets. */
const generalAdmission = { name: 'General admission', priceCents: 0 }

/** `input` as the stored columns. */
function toValues({ location, ...rest }: ValidEventInput): events.EventValues {
  return {
    ...rest,
    venueName: location.kind === 'in_person' ? location.venueName : null,
    venueAddress: location.kind === 'in_person' ? location.address : null,
    onlineUrl: location.kind === 'online' ? location.url : null,
  }
}

function hasEnded(event: Pick<events.EventDetails, 'endsAt'>, now: Date) {
  return event.endsAt <= now
}

export function hasStarted(event: Pick<events.EventRow, 'startsAt'>, now: Date) {
  return event.startsAt <= now
}

/**
 * Why the Event takes no edits, to it or its Ticket Types, at `now`: it is
 * Cancelled, or Published and ended. Undefined when it takes them.
 */
export function closedToEdits(
  event: Pick<events.EventDetails, 'status' | 'endsAt'>,
  now: Date,
): 'EVENT_CANCELLED' | 'EVENT_ENDED' | undefined {
  if (event.status === 'cancelled') return 'EVENT_CANCELLED'
  if (event.status === 'published' && hasEnded(event, now)) return 'EVENT_ENDED'
  return undefined
}

/** Where the stored Event happens. */
function locationOf({
  venueName,
  venueAddress,
  onlineUrl,
}: Pick<events.EventDetails, 'venueName' | 'venueAddress' | 'onlineUrl'>): EventLocation {
  // The schema's CHECK guarantees exactly one of the two.
  return onlineUrl
    ? { kind: 'online', url: onlineUrl }
    : { kind: 'in_person', venueName: venueName ?? '', address: venueAddress ?? '' }
}

type StoredEvent = Pick<
  events.EventDetails,
  'title' | 'shortCode' | 'venueName' | 'venueAddress' | 'onlineUrl'
>

/** A stored Event with its location and slug, as the manage page and confirmation email show it. */
export function toEvent<TEvent extends StoredEvent>({
  venueName,
  venueAddress,
  onlineUrl,
  ...event
}: TEvent) {
  const location = locationOf({ venueName, venueAddress, onlineUrl })
  return { ...event, location, slug: eventSlug(event.title, event.shortCode) }
}

/** The support email of the Org `orgId`, which runs an Event. */
export async function supportEmailOf(db: Db, orgId: string) {
  const org = await findOrg(db, orgId)
  // The foreign key cascades, so an Event's Org always exists.
  if (!org) throw new Error(`Org ${orgId} is missing`)
  return org.supportEmail
}

/** A stored Event as the manage page shows it, its currency narrowed to the list. */
function toManagedEvent(stored: events.EventDetails) {
  return { ...toEvent(stored), currency: currency.parse(stored.currency) }
}

export type Event = ReturnType<typeof toManagedEvent>

/**
 * Creates a Draft Event in the Org with one free Ticket Type with no limit,
 * "General admission". Callers check the Member may.
 */
export async function createEvent(db: Db, orgId: string, input: ValidEventInput): Promise<Event> {
  const values = toValues(input)
  for (let attempt = 0; attempt < shortCodeTries; attempt++) {
    const shortCode = newShortCode()
    const created = await events.insertWithTicketType(
      db,
      orgId,
      { ...values, id: crypto.randomUUID(), shortCode },
      { ...generalAdmission, id: crypto.randomUUID() },
    )
    if (created) return toManagedEvent(created)
  }
  throw new Error(`No free Event short code after ${shortCodeTries} tries`)
}

/**
 * Changes the Org's Event with `shortCode`, if it is still at `version`, isn't
 * Cancelled and isn't a Published Event that has ended, or returns undefined
 * when the Org has none. Its currency changes only while it has no Orders, and
 * an in-person Event moves online only while none of its tickets is checked in.
 * When its times or location changed, returns what they were and the
 * recipients for the active Registrations. Callers check the Member may.
 */
export async function updateEvent(
  db: Db,
  orgId: string,
  shortCode: string,
  version: number,
  input: ValidEventInput,
): Promise<
  | Result<
      { event: Event; change: EventChange; attendees: Addressee[] },
      | 'EVENT_CONFLICT'
      | 'EVENT_CANCELLED'
      | 'EVENT_ENDED'
      | 'CURRENCY_LOCKED'
      | 'EVENT_HAS_CHECK_INS'
    >
  | undefined
> {
  const now = new Date()
  const values = toValues(input)
  const updated = await events.withLockedEvent(db, { orgId, shortCode }, async (tx, before) => {
    const closed = closedToEdits(before, now)
    if (closed) return fail(closed)
    if (before.version !== version) return fail('EVENT_CONFLICT')
    if (before.currency !== values.currency && (await events.hasOrder(tx, before))) {
      return fail('CURRENCY_LOCKED')
    }
    const movesOnline = locationOf(before).kind === 'in_person' && input.location.kind === 'online'
    if (movesOnline && (await hasCheckIns(tx, before))) return fail('EVENT_HAS_CHECK_INS')
    const after = await events.update(tx, before, version, values)
    if (!after) return undefined
    const event = toManagedEvent(after)
    const { startsAt, endsAt, timeZone } = before
    const change = changeOf({ startsAt, endsAt, timeZone, location: locationOf(before) }, event)
    const told = change.timesBefore || change.locationBefore
    const holders = told ? await activeTicketHolders(tx, before) : []
    return ok({ event, change, holders })
  })
  if (!updated?.ok) return updated
  const { holders, ...rest } = updated.value
  return ok({ ...rest, attendees: await ticketRecipients(db, holders) })
}

type Addressee = { id: string; email: string; paid: boolean }

async function ticketRecipients(db: Db, holders: TicketHolder[]) {
  const buyerIds = new Set(holders.filter((row) => !row.attendeeEmail).map((row) => row.buyerId))
  const buyers = await findPersonsAsShown(db, [...buyerIds])
  const recipients = new Map<string, Addressee>()
  for (const holder of holders) {
    const to = recipientOf(holder, buyers)
    if (!to) continue
    const paid = holder.priceCents > 0 || recipients.get(to.email)?.paid === true
    recipients.set(to.email, { ...to, paid })
  }
  return [...recipients.values()]
}

/**
 * Who a ticket's emails go to: the Attendee of a named ticket, claimed or not, else its Buyer,
 * looked up in `buyers`. Undefined when the Buyer isn't there.
 */
export function recipientOf(
  { id, personId, attendeeEmail, buyerId }: TicketHolder,
  buyers: Awaited<ReturnType<typeof findPersonsAsShown>>,
) {
  const email = (attendeeEmail ?? buyers.get(buyerId)?.email)?.toLowerCase()
  if (!email) return undefined
  return { id: attendeeEmail ? (personId ?? id) : buyerId, email }
}

/** The Org's Event with `shortCode`, or undefined when the Org has none. */
export async function findEvent(db: Db, orgId: string, shortCode: string) {
  const event = await events.findByShortCode(db, orgId, shortCode)
  return event && toManagedEvent(event)
}

/**
 * Moves the Org's Event with `shortCode` to `to`, Draft to Published or back,
 * if it is still at `version` and nobody is registered for it, or returns
 * undefined when the Org has none. Publishing paid Ticket Types needs the
 * Org's Stripe account to take payments, read live. Callers check the Member may.
 */
export async function changeEventStatus(
  db: Db,
  payments: Payments,
  orgId: string,
  shortCode: string,
  version: number,
  to: StatusTarget,
): Promise<
  | Result<
      Event,
      'EVENT_CONFLICT' | 'EVENT_HAS_REGISTRATIONS' | 'EVENT_ENDED' | 'PAYMENTS_NOT_ENABLED'
    >
  | undefined
> {
  const from = statusBefore(to)
  const now = new Date()
  if (
    to === 'published' &&
    (await hasPaid(db, orgId, { shortCode })) &&
    !(await canTakePayments(db, payments, orgId))
  ) {
    return fail('PAYMENTS_NOT_ENABLED')
  }
  return events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    if (event.version !== version || event.status !== from) return fail('EVENT_CONFLICT')
    if (to === 'published' && hasEnded(event, now)) return fail('EVENT_ENDED')
    if (await events.hasRegistrations(tx, event)) return fail('EVENT_HAS_REGISTRATIONS')
    const moved = await events.updateStatus(tx, event, version, to)
    return moved && ok(toManagedEvent(moved))
  })
}

/**
 * Cancels the Org's Published Event with `shortCode`, as `personId`, if it is
 * still at `version`, hasn't started and has no checked-in ticket, with every
 * pending Order and every pending and active Registration for it. Expires its
 * open Checkouts first, between locks as it calls Stripe. Cancelled is final.
 * Returns the Event and one recipient per address with whether any of their
 * active tickets was paid, or undefined when the Org has no such Event. Callers
 * check the Member may.
 */
export async function cancelEvent(
  db: Db,
  payments: Payments,
  orgId: string,
  shortCode: string,
  version: number,
  personId: string,
): Promise<
  | Result<
      { event: Event; attendees: Addressee[] },
      'EVENT_CONFLICT' | 'EVENT_STARTED' | 'EVENT_HAS_CHECK_INS'
    >
  | undefined
> {
  /** What Stripe said of each Checkout asked to expire, by payment id. */
  const asked = new Map<string, 'expired' | 'maybe_paid'>()
  /** The payment ids of the open Checkouts the current try set out to expire. */
  let tried = new Set<string>()
  let tries = 0
  for (;;) {
    const result = await events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
      if (event.version !== version || event.status !== 'published') return fail('EVENT_CONFLICT')
      if (hasStarted(event, new Date())) return fail('EVENT_STARTED')
      // Checked on every round: a ticket may be checked in while Stripe is called.
      if (await hasCheckIns(tx, event)) return fail('EVENT_HAS_CHECK_INS')
      const pending = await checkouts.lockPendingPayments(tx, event)
      const open = pending.flatMap(({ paymentId, accountId, checkoutId }) =>
        checkoutId && !asked.has(paymentId) ? [{ paymentId, accountId, checkoutId }] : [],
      )
      if (open.length) return ok({ open })
      const idsOf = (rows: checkouts.PendingPayment[]) => rows.map((row) => row.paymentId)
      // `startCheckout` expires a Checkout it can no longer store.
      const unstarted = pending.filter((payment) => !payment.checkoutId)
      // One that may be paid stays pending, for the webhook to record its payment.
      const expired = pending.filter((payment) => asked.get(payment.paymentId) === 'expired')
      await checkouts.endPayments(tx, event, idsOf(unstarted), 'cancelled')
      await checkouts.endPayments(tx, event, idsOf(expired), 'expired')
      const holders = await activeTicketHolders(tx, event)
      const cancelled = await events.cancel(tx, event, version, personId)
      return cancelled && ok({ cancelled, holders })
    })
    if (!result?.ok) return result
    if ('cancelled' in result.value) {
      const { cancelled, holders } = result.value
      return ok({
        event: toManagedEvent(cancelled),
        attendees: await ticketRecipients(db, holders),
      })
    }
    const { open } = result.value
    let batch = open.filter(({ paymentId }) => tried.has(paymentId))
    // A new try starts only once the last one's Checkouts are all asked and new ones remain.
    if (!batch.length) {
      if (++tries > cancelTries) {
        throw new Error(`Event ${shortCode} still had new Checkouts after ${cancelTries} tries`)
      }
      tried = new Set(open.map(({ paymentId }) => paymentId))
      batch = open
    }
    // One batch per round, so the next round's lock rechecks the Event before Stripe is called again.
    await Promise.all(
      batch.slice(0, expireBatch).map(async ({ paymentId, accountId, checkoutId }) => {
        const answer = await payments.expireCheckout(accountId, checkoutId)
        // An account out of reach can't say, and mustn't keep the Event from being cancelled.
        asked.set(paymentId, answer.ok && !answer.value.paid ? 'expired' : 'maybe_paid')
      }),
    )
  }
}

/**
 * The Published or Cancelled Event with `shortCode` as anyone may see it, with
 * its Ticket Types and their prices, or undefined. It has no join link: only
 * Members and registered attendees get that.
 */
export async function findPublishedEvent(db: Db, shortCode: string) {
  const [row, ticketTypes] = await Promise.all([
    events.findPublishedByShortCode(db, shortCode),
    listOfPublished(db, shortCode),
  ])
  if (!row) return undefined
  const { venueName, venueAddress, organizationId, ...event } = row
  const org = await findOrg(db, organizationId)
  // The foreign key cascades, so an Event's Org always exists.
  if (!org) throw new Error(`Org ${organizationId} of Event ${shortCode} is missing`)
  // The schema's CHECK guarantees a venue or a join link; no venue means online.
  const location =
    venueName === null
      ? { kind: 'online' as const }
      : { kind: 'in_person' as const, venueName, address: venueAddress ?? '' }
  return {
    ...event,
    currency: currency.parse(event.currency),
    location,
    slug: eventSlug(event.title, event.shortCode),
    org: { name: org.name, slug: org.slug, logo: org.logo, termsUrl: org.termsUrl },
    ticketTypes: ticketTypes.map(({ capacity, registeredCount, ...ticket }) => {
      const limit = quantityLimit({ capacity, registeredCount })
      return {
        ...ticket,
        soldOut: limit === 0,
        maxQuantity: limit,
      }
    }),
  }
}

/** The Org's Events, latest start first, a page at a time. */
export async function listEventsOfOrg(db: Db, orgId: string, page: PageInput) {
  const { items, nextCursor } = await events.listForOrg(db, orgId, page)
  return {
    items: items.map((event) => ({ ...event, slug: eventSlug(event.title, event.shortCode) })),
    nextCursor,
  }
}
