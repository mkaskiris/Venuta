import type { Db } from '@venuta/db'
import * as refunds from '@venuta/db/event/refund.repository'
import type { Payments, RefundChanged } from '../payments/payments.ts'

/**
 * Records a refund the organizer made in Stripe, as Stripe returns it now, so
 * a repeat or out-of-order delivery leaves what Stripe says. A refund Stripe
 * no longer shows, or of a payment Venuta doesn't have, changes nothing. A
 * refund never touches the Registration.
 */
export async function recordRefund(
  db: Db,
  payments: Payments,
  changed: RefundChanged,
): Promise<void> {
  const read = await payments.readRefund(changed.accountId, changed.refundId)
  if (!read.ok || !read.value.paymentId) return
  const { refundId, paymentId, amountCents, status, createdAt } = read.value
  await refunds.upsert(db, crypto.randomUUID(), changed.accountId, paymentId, {
    providerRefundId: refundId,
    amountCents,
    status,
    createdAt,
  })
}
