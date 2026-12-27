import { type Db, fail, ok, type Result } from '@venuta/db'
import * as checkouts from '@venuta/db/event/checkout.repository'
import * as events from '@venuta/db/event/event.repository'
import * as registrations from '@venuta/db/event/registration.repository'
import { findPersonsAsShown } from '../identity/index.ts'
import type {
  CheckoutCompleted,
  CheckoutExpired,
  CheckoutRequest,
  Payments,
  PaymentsFailure,
} from '../payments/payments.ts'
import { orgOfEvent, toEvent } from './event.ts'

/** How long the buyer has to pay before Stripe expires the Checkout and their place can go. */
const checkoutMinutes = 30

/** A pending Order's rows, with the lines Stripe charges for it. */
type Held = Pick<CheckoutRequest, 'accountId' | 'orderId' | 'items' | 'termsAgreement'> & {
  paymentId: string
  /** The code on the page that leaving Checkout returns to. */
  promoCode: string | null
}

/**
 * Creates the Stripe Checkout for a held Order and returns its URL. Outside the
 * Event's lock, since it calls Stripe. When the Org's account can't take
 * payments, or Stripe fails, the Order is cancelled and its place freed; a
 * Stripe error is thrown, so the buyer sees a generic one.
 */
export async function startCheckout(
  db: Db,
  payments: Payments,
  event: { organizationId: string; shortCode: string; slug: string; currency: string },
  held: Held,
  buyer: { email: string; needsInvoice: boolean },
  baseUrl: string,
): Promise<Result<string, 'ORGANIZER_CANNOT_TAKE_PAYMENTS'>> {
  const release = () =>
    events.withLockedEvent(
      db,
      { orgId: event.organizationId, shortCode: event.shortCode },
      (tx, locked) => checkouts.release(tx, locked, held.paymentId, 'cancelled'),
    )
  const created = await createIfAccountCanPay(payments, {
    accountId: held.accountId,
    orderId: held.orderId,
    items: held.items,
    currency: event.currency,
    expiresAt: new Date(Date.now() + checkoutMinutes * 60_000),
    buyerEmail: buyer.email,
    cancelUrl: `${baseUrl}/events/${event.slug}${held.promoCode === null ? '' : `?code=${held.promoCode}`}`,
    successUrl: `${baseUrl}/my-tickets?event=${event.slug}&orderId=${held.orderId}`,
    termsAgreement: held.termsAgreement,
    needsInvoice: buyer.needsInvoice,
  }).catch(async (error: unknown) => {
    await release()
    throw error
  })
  if (!created) {
    await release()
    return fail('ORGANIZER_CANNOT_TAKE_PAYMENTS')
  }
  const { checkoutId, url } = created
  if (!(await checkouts.storeCheckout(db, event.organizationId, held.paymentId, checkoutId))) {
    // Its Order was started again or its Event cancelled meanwhile, so nothing would record this checkout's payment.
    await payments.expireCheckout(held.accountId, checkoutId)
    throw new Error(`Order ${held.orderId} was released before its Checkout was stored`)
  }
  return ok(url)
}

async function createIfAccountCanPay(payments: Payments, request: CheckoutRequest) {
  // Stripe refuses a Checkout on such an account with an error that looks like any other.
  const account = await payments.readAccount(request.accountId)
  if (!account.ok || account.value.state !== 'can_take_payments') return undefined
  const created = await payments.createCheckout(request)
  return created.ok ? created.value : undefined
}

/** Only the delivery that activates the tickets returns an Order to email. */
export async function completeCheckout(db: Db, completed: CheckoutCompleted) {
  const found = await checkouts.findByCheckout(db, completed.accountId, completed.checkoutId)
  if (!found) return undefined
  const key = { orgId: found.orgId, shortCode: found.shortCode }
  const done = await events.withLockedEvent(db, key, async (tx, event) => {
    const recorded = await checkouts.complete(tx, event, found.paymentId, {
      providerPaymentId: completed.paymentId,
      providerInvoiceId: completed.invoiceId,
    })
    if (!recorded) return undefined
    const { orderId, buyerId } = recorded
    return { event, buyerId, tickets: await registrations.listOfOrder(tx, event, orderId, buyerId) }
  })
  if (!done?.tickets.length) return undefined
  const buyer = (await findPersonsAsShown(db, [done.buyerId])).get(done.buyerId)
  if (!buyer) throw new Error(`Person ${done.buyerId} not found`)
  const { tickets } = done
  const confirmed =
    tickets.find((ticket) => ticket.own) ??
    tickets.find(
      ({ attendeeEmail }) => attendeeEmail && attendeeEmail !== buyer.email.toLowerCase(),
    )
  if (!confirmed) return undefined
  const event = toEvent<events.EventRow>(done.event)
  return {
    buyer: { ...buyer, id: done.buyerId },
    tickets,
    payment: { invoicedRegistrationId: completed.invoiceId ? confirmed.id : null },
    event: { ...event, org: await orgOfEvent(db, event.organizationId) },
  }
}

/**
 * Stripe's hosted page for the invoice of the Buyer's Order containing Registration
 * `registrationId`, read from Stripe on every call. A cancelled Registration
 * keeps its invoice. Undefined when they have no such Order with one.
 */
export async function findInvoiceUrl(
  db: Db,
  payments: Payments,
  registrationId: string,
  personId: string,
): Promise<Result<{ url: string }, PaymentsFailure> | undefined> {
  const found = await checkouts.findInvoiceOf(db, registrationId, personId)
  return found && payments.readInvoiceUrl(found.accountId, found.invoiceId)
}

/**
 * Records a Checkout that expired unpaid: its payment expired, its Order and
 * Registrations cancelled and their places back on sale. Changes nothing once the
 * payment is no longer pending, so a repeat delivery, or one after the
 * Checkout completed, is harmless.
 */
export async function expireCheckout(db: Db, expired: CheckoutExpired): Promise<void> {
  const found = await checkouts.findByCheckout(db, expired.accountId, expired.checkoutId)
  if (!found) return
  await events.withLockedEvent(
    db,
    { orgId: found.orgId, shortCode: found.shortCode },
    (tx, event) => checkouts.release(tx, event, found.paymentId, 'expired'),
  )
}
