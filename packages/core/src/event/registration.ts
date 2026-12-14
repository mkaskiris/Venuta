import { type Db, fail, ok, type Result } from '@venuta/db'
import * as checkouts from '@venuta/db/event/checkout.repository'
import * as events from '@venuta/db/event/event.repository'
import * as registrations from '@venuta/db/event/registration.repository'
import { findPersonsAsShown } from '../identity/index.ts'
import { connectedPaymentAccountId, findOrg } from '../organization/index.ts'
import type { PageInput } from '../page.ts'
import type { Payments } from '../payments/payments.ts'
import { startCheckout } from './checkout.ts'
import { hasStarted, supportEmailOf, toEvent } from './event.ts'
import type { OrderTickets } from './order-input.ts'
import { checksCreditNote, paidOrderOf } from './paid-order.ts'
import { eventSlug } from './short-code.ts'
import { vatAmountCents } from './vat.ts'

/** Who registers; `needsInvoice` makes a paid Ticket Type's Checkout issue one. */
type Buyer = { id: string; email: string; needsInvoice: boolean }

/** A free Order completes at once. A single paid ticket holds a place until Checkout finishes. */
export function registerForEvent(
  db: Db,
  payments: Payments,
  shortCode: string,
  tickets: OrderTickets,
  buyer: Buyer & { acceptedTermsUrl: string | null; additional: boolean },
  baseUrl: string,
  termsAgreement: (termsUrl: string) => string,
): Promise<Registered | undefined> {
  return register(db, payments, shortCode, tickets, buyer, baseUrl, termsAgreement)
}

/**
 * Starts the Person `buyer`'s paid Registration for the Event with `shortCode`
 * again, when they left its Stripe Checkout unpaid. Expires that Checkout
 * first, outside the Event's lock as it calls Stripe; if they paid it
 * meanwhile, fails with ALREADY_REGISTERED and changes nothing. Otherwise
 * cancels its Order, frees its place and registers them on the same Ticket
 * Type, as `registerForEvent` does, with the terms they accepted on that Order.
 * Whether they need an invoice is asked again, as it isn't stored.
 * Undefined when they have no pending Order.
 */
export async function startCheckoutAgain(
  db: Db,
  payments: Payments,
  shortCode: string,
  buyer: Buyer,
  baseUrl: string,
  termsAgreement: (termsUrl: string) => string,
): Promise<Registered | undefined> {
  const held = await checkouts.findHeldOf(db, shortCode, buyer.id)
  if (!held) return undefined
  // Without a checkout id, its creation is under way; `startCheckout` expires one it can no longer store.
  if (held.checkoutId) {
    const expired = await payments.expireCheckout(held.accountId, held.checkoutId)
    if (!expired.ok) return giveUpHeldPlace(db, shortCode, held.registrationId, buyer.id)
    if (expired.value.paid) return fail('ALREADY_REGISTERED')
  }
  return register(
    db,
    payments,
    shortCode,
    [{ ticketTypeId: held.ticketTypeId, quantity: 1 }],
    { ...buyer, additional: false, acceptedTermsUrl: held.acceptedTermsUrl },
    baseUrl,
    termsAgreement,
    held,
  )
}

/**
 * Frees the place of a Checkout on an account out of reach. Stripe can't say whether it was
 * paid, so its Order and payment stay pending for a late webhook to record.
 */
function giveUpHeldPlace(db: Db, shortCode: string, registrationId: string, personId: string) {
  return events.withLockedEvent(db, { publicShortCode: shortCode }, async (tx, event) => {
    const found = await registrations.findById(tx, event, registrationId)
    if (found?.status === 'active') return fail('ALREADY_REGISTERED')
    if (found?.status === 'pending') await registrations.cancel(tx, event, found, personId)
    return fail('ORGANIZER_CANNOT_TAKE_PAYMENTS')
  })
}

/** A registration made: a free one at once, a paid one with the Checkout to pay it on. */
type Registered =
  | Result<
      | { checkoutUrl: null; event: RegisteredEvent; tickets: OrderTicket[] }
      | { checkoutUrl: string },
      | 'REGISTRATION_CLOSED'
      | 'PAID_TICKET_ONLY'
      | 'EVENT_CONFLICT'
      | 'ALREADY_REGISTERED'
      | 'TERMS_NOT_ACCEPTED'
      | 'ORGANIZER_CANNOT_TAKE_PAYMENTS'
    >
  | { ok: false; reason: 'SOLD_OUT'; ticketType: string; remaining: number }

/** `registerForEvent`, first releasing the Person's held Order `releasing` under the same lock. */
async function register(
  db: Db,
  payments: Payments,
  shortCode: string,
  tickets: OrderTickets,
  buyer: Buyer & { acceptedTermsUrl: string | null; additional: boolean },
  baseUrl: string,
  termsAgreement: (termsUrl: string) => string,
  releasing?: { paymentId: string; checkoutId: string | null },
): Promise<Registered | undefined> {
  const shown = (await findPersonsAsShown(db, [buyer.id])).get(buyer.id)
  if (!shown) throw new Error(`Person ${buyer.id} not found`)
  const attendee = { id: buyer.id, name: shown.name, email: shown.email.toLowerCase() }
  const now = new Date()
  const key = { publicShortCode: shortCode }
  const taken = await events.withLockedEvent(db, key, async (tx, event) => {
    if (releasing) {
      // The same status Stripe's `checkout.session.expired` records, whichever comes first.
      const ended = releasing.checkoutId ? 'expired' : 'cancelled'
      await checkouts.release(tx, event, releasing.paymentId, ended)
    }
    const { existing, types } = await registrations.findRegisterState(
      tx,
      event,
      tickets.map((ticket) => ticket.ticketTypeId),
      attendee,
    )
    // A second submit of the original Order must not silently buy unnamed tickets.
    if (buyer.additional) {
      if (!existing.some((row) => row.personId === buyer.id && row.status === 'active'))
        return fail('EVENT_CONFLICT')
    } else if (existing.length) return fail('ALREADY_REGISTERED')
    if (event.status !== 'published' || hasStarted(event, now)) return fail('REGISTRATION_CLOSED')
    const lines = []
    for (const { ticketTypeId, quantity } of tickets) {
      const type = types.find((type) => type.id === ticketTypeId)
      if (!type) return undefined
      if (type.priceCents > 0 && (buyer.additional || tickets.length > 1 || quantity > 1))
        return fail('PAID_TICKET_ONLY')
      if (type.capacity !== null && type.capacity - type.registeredCount < quantity) {
        return {
          ok: false,
          reason: 'SOLD_OUT',
          ticketType: type.name,
          remaining: type.capacity - type.registeredCount,
        } as const
      }
      lines.push({
        ...type,
        registrations: Array.from({ length: quantity }, (_, index) => ({
          id: crypto.randomUUID(),
          attendee: !buyer.additional && lines.length === 0 && index === 0 ? attendee : null,
        })),
        vatAmountCents: vatAmountCents(type.priceCents, type.vatRateBp),
      })
    }
    const [ticketType] = lines
    const first = ticketType?.registrations[0]
    if (!ticketType || !first) return undefined
    const { priceCents, vatRateBp } = ticketType
    const orderId = crypto.randomUUID()
    let payment:
      | { paymentId: string; accountId: string; acceptedTermsUrl: string | null }
      | undefined
    if (priceCents > 0) {
      const paymentAccountId = await connectedPaymentAccountId(tx, event.organizationId)
      // A paid Ticket Type can stay on sale after a disconnect that raced its pricing (VEN-58).
      if (!paymentAccountId) return fail('ORGANIZER_CANNOT_TAKE_PAYMENTS')
      const termsUrl = (await findOrg(tx, event.organizationId))?.termsUrl ?? null
      if (termsUrl !== null && buyer.acceptedTermsUrl !== termsUrl)
        return fail('TERMS_NOT_ACCEPTED')
      payment = {
        paymentId: crypto.randomUUID(),
        accountId: paymentAccountId,
        acceptedTermsUrl: termsUrl,
      }
    }
    await registrations.register(tx, event, lines, buyer.id, orderId, payment)
    const held = payment && {
      orderId,
      registrationId: first.id,
      paymentId: payment.paymentId,
      accountId: payment.accountId,
      ticketTypeId: ticketType.id,
      item: { name: `${event.title}: ${ticketType.name}`, priceCents, vatRateBp },
      termsAgreement: payment.acceptedTermsUrl && termsAgreement(payment.acceptedTermsUrl),
    }
    const ordered = lines.flatMap((line) =>
      line.registrations.map((ticket) => ({
        id: ticket.id,
        ticketType: line.name,
        own: ticket.attendee !== null,
      })),
    )
    return ok({ event: toEvent<events.EventRow>(event), held, ordered })
  })
  if (!taken?.ok) return taken
  const { event, held } = taken.value
  if (held) {
    const checkout = await startCheckout(db, payments, event, held, buyer, baseUrl)
    return checkout.ok ? ok({ checkoutUrl: checkout.value }) : checkout
  }
  return ok({
    checkoutUrl: null,
    tickets: taken.value.ordered,
    event: { ...event, supportEmail: await supportEmailOf(db, event.organizationId) },
  })
}

export type OrderTicket = { id: string; ticketType: string; own: boolean }

export type RegisteredEvent = ReturnType<typeof toEvent<events.EventRow>> & {
  supportEmail: string
}

/**
 * Cancels the Person's free Registration for the Event with `shortCode` until
 * it starts; a paid one only the organizers cancel. Undefined when they have
 * no active Registration for it.
 */
export async function cancelRegistration(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<Result<null, 'REGISTRATION_CLOSED' | 'REGISTRATION_PAID'> | undefined> {
  const now = new Date()
  return events.withLockedEvent(db, { publicShortCode: shortCode }, async (tx, event) => {
    const active = await registrations.findActive(tx, event, personId)
    if (!active) return undefined
    if (active.priceCents > 0) return fail('REGISTRATION_PAID')
    if (hasStarted(event, now)) return fail('REGISTRATION_CLOSED')
    await registrations.cancel(tx, event, active, personId)
    return ok(null)
  })
}

/**
 * Cancels the Org's Registration `registrationId` at its Event with
 * `shortCode`, as the organizer `organizerId`, until the Event starts. Returns
 * email details for a claimed Registration, null for an unclaimed one,
 * or undefined when the Org's Event has no such Registration.
 * The organizer handles refunds in Stripe.
 * Callers check the Member may.
 */
export async function cancelAttendeeRegistration(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  organizerId: string,
): Promise<
  | Result<CancelledRegistration | null, 'REGISTRATION_CLOSED' | 'REGISTRATION_NOT_ACTIVE'>
  | undefined
> {
  const now = new Date()
  const cancelled = await events.withLockedEvent(db, { orgId, shortCode }, async (tx, event) => {
    const found = await registrations.findById(tx, event, registrationId)
    if (!found) return undefined
    switch (found.status) {
      case 'active':
        break
      case 'pending':
      case 'cancelled':
        return fail('REGISTRATION_NOT_ACTIVE')
      default:
        found.status satisfies never
    }
    if (hasStarted(event, now)) return fail('REGISTRATION_CLOSED')
    await registrations.cancel(tx, event, found, organizerId)
    const { title, startsAt, endsAt, timeZone } = event
    return ok({
      personId: found.personId,
      paid: found.priceCents > 0,
      event: { title, startsAt, endsAt, timeZone, shortCode: event.shortCode },
    })
  })
  if (!cancelled?.ok) return cancelled
  const { personId, paid, event } = cancelled.value
  if (personId === null) return ok(null)
  const attendee = (await findPersonsAsShown(db, [personId])).get(personId)
  if (!attendee) throw new Error(`Person ${personId} not found`)
  return ok({
    email: attendee.email,
    paid,
    event: { ...event, slug: eventSlug(event.title, event.shortCode) },
  })
}

/** A Registration an organizer cancelled: whom to tell, and about which Event. */
export type CancelledRegistration = {
  email: string
  paid: boolean
  event: registrations.ListedEventRow & { slug: string }
}

/**
 * Only an active Registration reveals payment details, the join link and support email.
 */
export async function findRegistration(db: Db, shortCode: string, personId: string) {
  const found = await registrations.findCurrentRegistration(db, shortCode, personId)
  if (!found) return undefined
  switch (found.status) {
    case 'cancelled':
    case 'pending':
      return {
        status: found.status,
        paid: false,
        invoicedRegistrationId: null,
        joinLink: null,
        supportEmail: null,
      }
    case 'active':
      return {
        status: found.status,
        paid: found.priceCents > 0,
        invoicedRegistrationId: found.invoiceId ? found.id : null,
        joinLink: found.onlineUrl,
        supportEmail: await supportEmailOf(db, found.orgId),
      }
    default:
      return found.status satisfies never
  }
}

export function listBuyerTickets(db: Db, shortCode: string, buyerId: string) {
  return registrations.listBuyerTickets(db, shortCode, buyerId)
}

/** The Events the Person is registered for that haven't ended, soonest first. */
export async function listRegisteredEvents(db: Db, personId: string) {
  const events = await registrations.listActiveOfPerson(db, personId)
  return events.map((event) => ({ ...event, slug: eventSlug(event.title, event.shortCode) }))
}

/**
 * The Registrations, pending, active and cancelled, for the Org's Event with
 * `shortCode`, newest first, a page at a time, with each attendee's name and
 * email and the price they hold, and how many paid Orders of the Event still
 * need a refund. `payments` links each payment and invoice in the
 * provider's dashboard; null for a reader who may not refund it. Callers check
 * that the reader may see the Registrations.
 */
export async function listRegistrationsOfEvent(
  db: Db,
  payments: Payments | null,
  orgId: string,
  shortCode: string,
  page: PageInput,
) {
  const { items, nextCursor, needsRefundCount } = await registrations.listOfEvent(
    db,
    orgId,
    shortCode,
    page,
  )
  const persons = await findPersonsAsShown(
    db,
    items.map((item) => item.personId ?? item.buyerId),
  )
  return {
    items: items.map((item) => {
      const { id, personId, status, priceCents, createdAt, payment } = item
      const shown =
        personId === null
          ? {
              name: item.attendeeName,
              email: item.attendeeEmail,
              unclaimed: true as const,
              buyer: item.attendeeName === null ? persons.get(item.buyerId) : undefined,
            }
          : persons.get(personId)
      if (!shown) throw new Error(`Person ${personId} not found`)
      return {
        id,
        ...shown,
        registeredAt: createdAt,
        status,
        priceCents,
        paymentUrl: payment?.paymentId
          ? (payments?.paymentUrl(payment.accountId, payment.paymentId) ?? null)
          : null,
        invoiceUrl: payment?.invoiceId
          ? (payments?.invoiceUrl(payment.accountId, payment.invoiceId) ?? null)
          : null,
        payment: payment && paidOrderOf(payment, status),
        checkCreditNote: checksCreditNote(payment),
      }
    }),
    nextCursor,
    needsRefundCount,
  }
}

/** A Registration as the Event's attendee list shows it: its `status` says whether it is still active. */
export type Attendee = Awaited<ReturnType<typeof listRegistrationsOfEvent>>['items'][number]
