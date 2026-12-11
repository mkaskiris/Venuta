/**
 * Where a paid Order's money stands: refunded once its succeeded refunds cover
 * the payment; below that, needs refund when its Registration was cancelled,
 * else partly refunded, refund failed when its only refunds failed, or paid.
 * A pending refund counts for nothing until it succeeds.
 */
export function paidOrderOf(
  payment: { amountCents: number; refundedCents: number | null; refundFailed: boolean | null },
  registration: 'pending' | 'active' | 'cancelled',
) {
  const refundedCents = payment.refundedCents ?? 0
  const status =
    refundedCents >= payment.amountCents
      ? 'refunded'
      : registration === 'cancelled'
        ? 'needs_refund'
        : refundedCents > 0
          ? 'partly_refunded'
          : payment.refundFailed
            ? 'refund_failed'
            : 'paid'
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
