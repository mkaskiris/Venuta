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
