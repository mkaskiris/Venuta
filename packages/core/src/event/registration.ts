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
import { eventSlug } from './short-code.ts'
import { vatAmountCents } from './vat.ts'

/** Who registers; `needsInvoice` makes a paid Ticket Type's Checkout issue one. */
type Buyer = { id: string; email: string; needsInvoice: boolean }

/**
 * Registers the Person `buyer` for the Published Event with `shortCode` on its
 * Ticket Type `ticketTypeId`, or registers them again after they cancelled. A
 * free one registers them at once, through a completed free Order, and returns
 * the Event and its Org's support email for the confirmation email. A paid one
 * holds their place through a pending Order and returns the Stripe Checkout
 * they pay it on. Undefined when there is no such Event or Ticket Type.
 */
export function registerForEvent(
  db: Db,
  payments: Payments,
  shortCode: string,
  ticketTypeId: string,
  buyer: Buyer & { acceptedTermsUrl: string | null },
  baseUrl: string,
  termsAgreement: (termsUrl: string) => string,
): Promise<Registered | undefined> {
  return register(db, payments, shortCode, ticketTypeId, buyer, baseUrl, termsAgreement)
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
    held.ticketTypeId,
    { ...buyer, acceptedTermsUrl: held.acceptedTermsUrl },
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
type Registered = Result<
  { checkoutUrl: null; event: RegisteredEvent } | { checkoutUrl: string },
  | 'REGISTRATION_CLOSED'
  | 'SOLD_OUT'
  | 'ALREADY_REGISTERED'
  | 'TERMS_NOT_ACCEPTED'
  | 'ORGANIZER_CANNOT_TAKE_PAYMENTS'
>

/** `registerForEvent`, first releasing the Person's held Order `releasing` under the same lock. */
async function register(
  db: Db,
  payments: Payments,
  shortCode: string,
  ticketTypeId: string,
  buyer: Buyer & { acceptedTermsUrl: string | null },
  baseUrl: string,
  termsAgreement: (termsUrl: string) => string,
  releasing?: { paymentId: string; checkoutId: string | null },
): Promise<Registered | undefined> {
  const now = new Date()
  const key = { publicShortCode: shortCode }
  const taken = await events.withLockedEvent(db, key, async (tx, event) => {
    if (releasing) {
      // The same status Stripe's `checkout.session.expired` records, whichever comes first.
      const ended = releasing.checkoutId ? 'expired' : 'cancelled'
      await checkouts.release(tx, event, releasing.paymentId, ended)
    }
    const state = await registrations.findRegisterState(tx, event, ticketTypeId, buyer.id)
    if (state.registered) return fail('ALREADY_REGISTERED')
    if (event.status !== 'published' || hasStarted(event, now)) return fail('REGISTRATION_CLOSED')
    const { ticketType } = state
    if (!ticketType) return undefined
    const { priceCents, vatRateBp } = ticketType
    const ids = { registrationId: crypto.randomUUID(), orderId: crypto.randomUUID() }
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
    const counted = await registrations.register(
      tx,
      event,
      { id: ticketTypeId, priceCents, vatRateBp },
      buyer.id,
      ids,
      vatAmountCents(priceCents, vatRateBp),
      payment,
    )
    if (!counted) return fail('SOLD_OUT')
    const held = payment && {
      ...ids,
      paymentId: payment.paymentId,
      accountId: payment.accountId,
      ticketTypeId,
      item: { name: `${event.title}: ${ticketType.name}`, priceCents, vatRateBp },
      termsAgreement: payment.acceptedTermsUrl && termsAgreement(payment.acceptedTermsUrl),
    }
    return ok({ event: toEvent<events.EventRow>(event), held })
  })
  if (!taken?.ok) return taken
  const { event, held } = taken.value
  if (held) {
    const checkout = await startCheckout(db, payments, event, held, buyer, baseUrl)
    return checkout.ok ? ok({ checkoutUrl: checkout.value }) : checkout
  }
  return ok({
    checkoutUrl: null,
    event: { ...event, supportEmail: await supportEmailOf(db, event.organizationId) },
  })
}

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
 * the attendee's email, the Event and whether the Registration was paid, for the
 * email that tells them, or undefined when the Org's Event has no such
 * Registration. A paid one isn't refunded: the organizer does that in Stripe.
 * Callers check the Member may.
 */
export async function cancelAttendeeRegistration(
  db: Db,
  orgId: string,
  shortCode: string,
  registrationId: string,
  organizerId: string,
): Promise<
  Result<CancelledRegistration, 'REGISTRATION_CLOSED' | 'REGISTRATION_NOT_ACTIVE'> | undefined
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
 * Whether the Person's Registration for the Event with `shortCode` is active or
 * waiting for its payment. Only an active one says whether it is paid and gets
 * the join link of an online Event, the Org's support email and, when Stripe issued an
 * invoice for it, its id to open that invoice with.
 */
export async function findRegistration(db: Db, shortCode: string, personId: string) {
  const found = await registrations.findCurrentRegistration(db, shortCode, personId)
  if (!found) return undefined
  switch (found.status) {
    case 'cancelled':
      return undefined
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

/** The Events the Person is registered for that haven't ended, soonest first. */
export async function listRegisteredEvents(db: Db, personId: string) {
  const events = await registrations.listActiveOfPerson(db, personId)
  return events.map((event) => ({ ...event, slug: eventSlug(event.title, event.shortCode) }))
}

/**
 * The Registrations, pending, active and cancelled, for the Org's Event with
 * `shortCode`, newest first, a page at a time, with each attendee's name and
 * email and the price they hold. `payments` links each payment in the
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
  const { items, nextCursor } = await registrations.listOfEvent(db, orgId, shortCode, page)
  const persons = await findPersonsAsShown(
    db,
    items.map((item) => item.personId),
  )
  return {
    items: items.map(({ id, personId, status, priceCents, createdAt, payment }) => {
      const shown = persons.get(personId)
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
        payment: payment && paidOrderOf(payment),
      }
    }),
    nextCursor,
  }
}

/**
 * Where a paid Order's money stands: refunded once its succeeded refunds cover
 * the payment, partly refunded below that, refund failed when its only refunds
 * failed, else paid. A pending refund leaves it paid.
 */
function paidOrderOf(payment: {
  amountCents: number
  refundedCents: number | null
  refundFailed: boolean | null
}) {
  const refundedCents = payment.refundedCents ?? 0
  const status =
    refundedCents >= payment.amountCents
      ? 'refunded'
      : refundedCents > 0
        ? 'partly_refunded'
        : payment.refundFailed
          ? 'refund_failed'
          : 'paid'
  return { status, refundedCents } as const
}

/** A Registration as the Event's attendee list shows it: its `status` says whether it is still active. */
export type Attendee = Awaited<ReturnType<typeof listRegistrationsOfEvent>>['items'][number]
