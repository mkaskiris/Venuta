import { describe, expect, it } from 'vitest'
import { checksCreditNote, paidOrderOf } from './paid-order.ts'

describe('a paid Order of 121.00', () => {
  it.each([
    // registration, succeeded refunds, a refund failed, status
    ['active', null, null, 'paid'],
    ['active', 5000, null, 'partly_refunded'],
    ['active', 12100, null, 'refunded'],
    ['active', null, true, 'refund_failed'],
    ['cancelled', null, null, 'needs_refund'],
    ['cancelled', 5000, null, 'needs_refund'],
    ['cancelled', null, true, 'needs_refund'],
    ['cancelled', 12100, null, 'refunded'],
    ['cancelled', 12100, true, 'refunded'],
  ] as const)('of a %s Registration, all cancelled, refunded %o, failed %o, is %s', (registration, refundedCents, refundFailed, status) => {
    const cancelledCents = registration === 'cancelled' ? 12100 : 0
    expect(
      paidOrderOf(
        { amountCents: 12100, refundedCents, refundFailed, cancelledCents },
        registration,
      ),
    ).toEqual({ status, refundedCents: refundedCents ?? 0 })
  })
})

describe('a paid Order of 3 tickets at 40.00, one of them cancelled', () => {
  it.each([
    // registration, succeeded refunds, status
    ['cancelled', null, 'needs_refund'],
    ['cancelled', 3999, 'needs_refund'],
    ['cancelled', 4000, 'partly_refunded'],
    ['cancelled', 12000, 'refunded'],
    ['active', null, 'paid'],
    ['active', 3999, 'partly_refunded'],
    ['active', 4000, 'partly_refunded'],
  ] as const)('shows its %s ticket, refunded %o, as %s', (registration, refundedCents, status) => {
    const payment = { amountCents: 12000, refundedCents, refundFailed: null, cancelledCents: 4000 }
    expect(paidOrderOf(payment, registration).status).toBe(status)
  })
})

describe('the credit-note reminder', () => {
  it.each([
    // invoice, succeeded refunds (pending and failed ones sum to nothing), reminds
    ['in_1', 5000, true],
    ['in_1', 12100, true],
    ['in_1', null, false],
    [null, 5000, false],
  ] as const)('for an Order with invoice %o, refunded %o: %s', (invoiceId, refundedCents, reminds) => {
    expect(checksCreditNote({ refundedCents, invoiceId })).toBe(reminds)
  })

  it('is off for a Registration with no payment', () => {
    expect(checksCreditNote(null)).toBe(false)
  })
})
