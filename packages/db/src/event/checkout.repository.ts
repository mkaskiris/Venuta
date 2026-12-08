import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type EventTx, type LockedEvent, underEvent } from './event.repository.ts'
import { event, order, payment, registration, ticketType } from './event.schema.ts'

/** A paid Order waiting for its payment: the rows a checkout moves together. */
export type HeldOrder = {
  orderId: string
  registrationId: string
  paymentId: string
  ticketTypeId: string
}

/** Stores the provider's checkout on the Org's pending payment `paymentId`. */
export async function storeCheckout(
  db: Db,
  orgId: string,
  paymentId: string,
  checkoutId: string,
): Promise<void> {
  await db
    .update(payment)
    .set({ providerCheckoutId: checkoutId })
    .where(
      and(
        eq(payment.organizationId, orgId),
        eq(payment.id, paymentId),
        eq(payment.status, 'pending'),
        isNull(payment.providerCheckoutId),
      ),
    )
}

/**
 * Ends the pending payment `paymentId` of the locked Event as `ended` (cancelled
 * when the checkout couldn't start, expired when the buyer never paid), cancels
 * its Order and Registration if still pending, and frees the Registration's
 * place. Changes nothing when the payment isn't pending, as on a repeat delivery
 * or after it succeeded.
 */
export async function release(
  tx: EventTx,
  of: LockedEvent,
  paymentId: string,
  ended: 'cancelled' | 'expired',
): Promise<void> {
  const [released] = await tx
    .update(payment)
    .set({ status: ended })
    .where(
      and(
        eq(payment.organizationId, of.organizationId),
        eq(payment.id, paymentId),
        eq(payment.status, 'pending'),
      ),
    )
    .returning({ orderId: payment.orderId })
  if (!released) return
  await tx
    .update(order)
    .set({ status: 'cancelled' })
    .where(and(underEvent(of, order), eq(order.id, released.orderId), eq(order.status, 'pending')))
  const [freed] = await tx
    .update(registration)
    .set({ status: 'cancelled', cancelledAt: sql`now()` })
    .where(
      and(
        underEvent(of, registration),
        eq(registration.orderId, released.orderId),
        eq(registration.status, 'pending'),
      ),
    )
    .returning({ ticketTypeId: registration.ticketTypeId })
  if (freed) {
    await tx
      .update(ticketType)
      .set({ registeredCount: sql`${ticketType.registeredCount} - 1` })
      .where(and(underEvent(of, ticketType), eq(ticketType.id, freed.ticketTypeId)))
  }
}

/**
 * The payment for the checkout `checkoutId` on the Stripe account
 * `accountId`, with its Org and Event. The stored payment names the Org, so a
 * checkout on any other account finds nothing.
 */
export async function findByCheckout(
  db: Db,
  accountId: string,
  checkoutId: string,
): Promise<{ paymentId: string; orgId: string; shortCode: string } | undefined> {
  const [found] = await db
    .select({ paymentId: payment.id, orgId: event.organizationId, shortCode: event.shortCode })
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
        eq(payment.provider, 'stripe'),
        eq(payment.providerAccountId, accountId),
        eq(payment.providerCheckoutId, checkoutId),
      ),
    )
  return found
}

/**
 * Records the pending payment `paymentId` of the locked Event as succeeded
 * with the provider's payment and invoice, completes its Order and makes its
 * Registration active. Undefined when the payment isn't pending, as on a
 * repeat delivery; `activated` is null when its Registration was cancelled meanwhile.
 */
export async function complete(
  tx: EventTx,
  of: LockedEvent,
  paymentId: string,
  paid: { providerPaymentId: string; providerInvoiceId: string | null },
): Promise<{ activated: { personId: string } | null } | undefined> {
  const [succeeded] = await tx
    .update(payment)
    .set({
      status: 'succeeded',
      providerPaymentId: paid.providerPaymentId,
      providerInvoiceId: paid.providerInvoiceId,
    })
    .where(
      and(
        eq(payment.organizationId, of.organizationId),
        eq(payment.id, paymentId),
        eq(payment.status, 'pending'),
      ),
    )
    .returning({ orderId: payment.orderId })
  if (!succeeded) return undefined
  await tx
    .update(order)
    .set({ status: 'completed' })
    .where(and(underEvent(of, order), eq(order.id, succeeded.orderId), eq(order.status, 'pending')))
  const [activated] = await tx
    .update(registration)
    .set({ status: 'active' })
    .where(
      and(
        underEvent(of, registration),
        eq(registration.orderId, succeeded.orderId),
        eq(registration.status, 'pending'),
      ),
    )
    .returning({ personId: registration.personId })
  return { activated: activated ?? null }
}
