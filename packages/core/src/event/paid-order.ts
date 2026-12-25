/** Whether a paid Order's money came back; only succeeded refunds count. */
export function refundedOrderOf(payment: { amountCents: number; refundedCents: number | null }) {
  const refundedCents = payment.refundedCents ?? 0
  const status =
    refundedCents >= payment.amountCents
      ? 'refunded'
      : refundedCents > 0
        ? 'partly_refunded'
        : 'paid'
  return { status, refundedCents } as const
}

/** The organizer's view of it, as one Registration shows it: also says when a refund is due or failed. */
export function paidOrderOf(
  payment: {
    amountCents: number
    refundedCents: number | null
    refundFailed: boolean | null
    cancelledCents: number
  },
  registration: 'pending' | 'active' | 'cancelled',
) {
  const { status: returned, refundedCents } = refundedOrderOf(payment)
  const status =
    returned !== 'refunded' &&
    registration === 'cancelled' &&
    refundedCents < payment.cancelledCents
      ? 'needs_refund'
      : returned === 'paid' && payment.refundFailed
        ? 'refund_failed'
        : returned
  return { status, refundedCents } as const
}

/**
 * Whether the organizer should check that a credit note was issued for an
 * invoiced Order with a succeeded refund: a plain refund doesn't create one,
 * and Venuta can't see credit notes.
 */
export function checksCreditNote(
  payment: { refundedCents: number | null; invoiceId: string | null } | null,
) {
  return payment?.invoiceId != null && (payment.refundedCents ?? 0) > 0
}
