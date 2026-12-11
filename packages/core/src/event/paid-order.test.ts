import { describe, expect, it } from 'vitest'
import { paidOrderOf } from './paid-order.ts'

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
  ] as const)('of a %s Registration, refunded %o, failed %o, is %s', (registration, refundedCents, refundFailed, status) => {
    expect(paidOrderOf({ amountCents: 12100, refundedCents, refundFailed }, registration)).toEqual({
      status,
      refundedCents: refundedCents ?? 0,
    })
  })
})
