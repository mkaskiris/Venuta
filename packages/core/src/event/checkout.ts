import type { Db } from '@venuta/db'
import * as checkouts from '@venuta/db/event/checkout.repository'
import * as events from '@venuta/db/event/event.repository'
import { findPersonsAsShown } from '../identity/index.ts'
import type {
  CheckoutCompleted,
  CheckoutExpired,
  CheckoutRequest,
  Payments,
} from '../payments/payments.ts'
import { supportEmailOf, toEvent } from './event.ts'

/** How long the buyer has to pay before Stripe expires the Checkout and their place can go. */
const checkoutMinutes = 30

/** A pending Order's rows, with the line Stripe charges for it and the terms the buyer accepted. */
type Held = checkouts.HeldOrder & Pick<CheckoutRequest, 'accountId' | 'item' | 'termsAgreement'>

/**
 * Creates the Stripe Checkout for a held Order and returns its URL. Outside the
 * Event's lock, since it calls Stripe. If Stripe fails, the Order is cancelled,
 * its place freed, and the error thrown, so the buyer sees a generic one.
 */
export async function startCheckout(
  db: Db,
  payments: Payments,
  event: { organizationId: string; shortCode: string; slug: string; currency: string },
  held: Held,
  buyerEmail: string,
  baseUrl: string,
): Promise<string> {
  const release = () =>
    events.withLockedEvent(
      db,
      { orgId: event.organizationId, shortCode: event.shortCode },
      (tx, locked) => checkouts.release(tx, locked, held.paymentId, 'cancelled'),
    )
  const created = await payments
    .createCheckout({
      accountId: held.accountId,
      orderId: held.orderId,
      item: held.item,
      currency: event.currency,
      expiresAt: new Date(Date.now() + checkoutMinutes * 60_000),
      buyerEmail,
      returnUrl: `${baseUrl}/events/${event.slug}`,
      termsAgreement: held.termsAgreement,
    })
    .catch(async (error: unknown) => {
      await release()
      throw error
    })
  if (!created.ok) {
    await release()
    throw new Error(`Stripe Checkout for Order ${held.orderId} failed: ${created.reason}`)
  }
  const { checkoutId, url } = created.value
  if (!(await checkouts.storeCheckout(db, event.organizationId, held.paymentId, checkoutId))) {
    // Its Order was started again meanwhile, so nothing would record this checkout's payment.
    await payments.expireCheckout(held.accountId, checkoutId)
    throw new Error(`Order ${held.orderId} was released before its Checkout was stored`)
  }
  return url
}

/**
 * Records a paid Checkout: its payment succeeded, its Order completed and its
 * Registration active. The stored payment says which Org it belongs to, so a
 * Checkout on any other account changes nothing. Returns whom to send the
 * confirmation email to, or undefined when there is nobody: an unknown
 * Checkout, a repeat delivery, or a Registration cancelled meanwhile.
 */
export async function completeCheckout(db: Db, completed: CheckoutCompleted) {
  const found = await checkouts.findByCheckout(db, completed.accountId, completed.checkoutId)
  if (!found) return undefined
  const key = { orgId: found.orgId, shortCode: found.shortCode }
  const done = await events.withLockedEvent(db, key, async (tx, event) => {
    const recorded = await checkouts.complete(tx, event, found.paymentId, {
      providerPaymentId: completed.paymentId,
      providerInvoiceId: completed.invoiceId,
    })
    return recorded?.activated && { personId: recorded.activated.personId, event }
  })
  if (!done) return undefined
  const buyer = (await findPersonsAsShown(db, [done.personId])).get(done.personId)
  if (!buyer) throw new Error(`Person ${done.personId} not found`)
  const event = toEvent<events.EventRow>(done.event)
  return {
    email: buyer.email,
    event: { ...event, supportEmail: await supportEmailOf(db, event.organizationId) },
  }
}

/**
 * Records a Checkout that expired unpaid: its payment expired, its Order and
 * Registration cancelled and the place back on sale. Changes nothing once the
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
