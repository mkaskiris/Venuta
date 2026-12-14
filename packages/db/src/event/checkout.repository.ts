import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Db } from '../index.ts'
import { type EventTx, isPublic, type LockedEvent, underEvent } from './event.repository.ts'
import { event, order, payment, registration, ticketType } from './event.schema.ts'

/** A paid Order waiting for its payment: the rows a checkout moves together. */
export type HeldOrder = {
  orderId: string
  registrationId: string
  paymentId: string
  ticketTypeId: string
}

/**
 * The Person's pending Order for the public Event with `shortCode`, with its
 * Stripe account and checkout; the checkout is null until Stripe created it.
 */
export async function findHeldOf(
  db: Db,
  shortCode: string,
  personId: string,
): Promise<
  | (HeldOrder & { accountId: string; checkoutId: string | null; acceptedTermsUrl: string | null })
  | undefined
> {
  const [found] = await db
    .select({
      orderId: order.id,
      registrationId: registration.id,
      paymentId: payment.id,
      ticketTypeId: registration.ticketTypeId,
      accountId: payment.providerAccountId,
      checkoutId: payment.providerCheckoutId,
      acceptedTermsUrl: order.acceptedTermsUrl,
    })
    .from(registration)
    .innerJoin(
      event,
      and(
        eq(event.organizationId, registration.organizationId),
        eq(event.id, registration.eventId),
      ),
    )
    .innerJoin(
      order,
      and(
        eq(order.organizationId, registration.organizationId),
        eq(order.id, registration.orderId),
      ),
    )
    .innerJoin(
      payment,
      and(eq(payment.organizationId, order.organizationId), eq(payment.orderId, order.id)),
    )
    .where(
      and(
        eq(event.shortCode, shortCode),
        isPublic,
        eq(registration.personId, personId),
        eq(registration.status, 'pending'),
        eq(order.status, 'pending'),
        eq(payment.status, 'pending'),
      ),
    )
  return found
}

/**
 * Stores the provider's checkout on the Org's pending payment `paymentId`.
 * False when the payment is no longer pending, as after starting it again or cancelling its Event.
 */
export async function storeCheckout(
  db: Db,
  orgId: string,
  paymentId: string,
  checkoutId: string,
): Promise<boolean> {
  const stored = await db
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
    .returning({ id: payment.id })
  return stored.length > 0
}

/** A pending payment; its checkout is null until the provider created it. */
export type PendingPayment = { paymentId: string; accountId: string; checkoutId: string | null }

/**
 * The locked Event's pending payments, locked too: `storeCheckout` doesn't take
 * the Event's lock, so it could otherwise store a checkout on one after this read.
 */
export function lockPendingPayments(tx: EventTx, of: LockedEvent): Promise<PendingPayment[]> {
  return tx
    .select({
      paymentId: payment.id,
      accountId: payment.providerAccountId,
      checkoutId: payment.providerCheckoutId,
    })
    .from(payment)
    .innerJoin(
      order,
      and(eq(order.organizationId, payment.organizationId), eq(order.id, payment.orderId)),
    )
    .where(and(underEvent(of, order), eq(payment.status, 'pending')))
    .for('update', { of: payment })
}

/** Ends the locked Event's payments `paymentIds` that are pending as `ended`. */
export async function endPayments(
  tx: EventTx,
  of: LockedEvent,
  paymentIds: string[],
  ended: 'cancelled' | 'expired',
): Promise<void> {
  await tx
    .update(payment)
    .set({ status: ended })
    .where(
      and(
        eq(payment.organizationId, of.organizationId),
        inArray(payment.id, paymentIds),
        eq(payment.status, 'pending'),
      ),
    )
}

/**
 * Ends the pending payment `paymentId` of the locked Event as `ended` (cancelled
 * when it has no checkout, expired when the buyer never paid its checkout), cancels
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
 * Registration active. Cancelling the Event cancels an Order whose payment is still
 * pending, so a cancelled one completes too. Undefined when the payment isn't pending, as on a
 * repeat delivery; `activated` is null when its Registration was cancelled meanwhile.
 */
export async function complete(
  tx: EventTx,
  of: LockedEvent,
  paymentId: string,
  paid: { providerPaymentId: string; providerInvoiceId: string | null },
): Promise<{ activated: { registrationId: string; personId: string | null } | null } | undefined> {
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
    .where(and(underEvent(of, order), eq(order.id, succeeded.orderId)))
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
    .returning({ registrationId: registration.id, personId: registration.personId })
  return { activated: activated ?? null }
}

/**
 * The Stripe account and invoice of the Person's Registration `registrationId`,
 * whatever its status, or undefined when it has no invoice or isn't theirs.
 */
export async function findInvoiceOf(
  db: Db,
  registrationId: string,
  personId: string,
): Promise<{ accountId: string; invoiceId: string } | undefined> {
  const [found] = await db
    .select({
      accountId: payment.providerAccountId,
      // The WHERE leaves no null.
      invoiceId: sql<string>`${payment.providerInvoiceId}`,
    })
    .from(registration)
    .innerJoin(
      payment,
      and(
        eq(payment.organizationId, registration.organizationId),
        eq(payment.orderId, registration.orderId),
      ),
    )
    .where(
      and(
        eq(registration.id, registrationId),
        eq(registration.personId, personId),
        isNotNull(payment.providerInvoiceId),
      ),
    )
  return found
}
