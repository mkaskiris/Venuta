import { describe, expect, it } from 'vitest'
import { attendeeStatusLabel, canCancelAttendee, paymentLabel } from './attendee-status'

describe('a Registration in the attendee list', () => {
  it.each([
    ['pending', 'Awaiting payment', false],
    ['active', 'Registered', true],
    ['cancelled', 'Cancelled', false],
  ] as const)('%s is labelled %s; an organizer may cancel it: %s', (status, label, cancellable) => {
    expect(attendeeStatusLabel(status)).toBe(label)
    expect(canCancelAttendee(status)).toBe(cancellable)
  })
})

describe('a paid Order in the attendee list', () => {
  it.each([
    [null, null],
    [{ status: 'paid', refundedCents: 0 }, 'Paid'],
    [{ status: 'refunded', refundedCents: 12100 }, 'Refunded'],
    [{ status: 'partly_refunded', refundedCents: 5000 }, 'Partly refunded (€50.00)'],
    [{ status: 'refund_failed', refundedCents: 0 }, 'Refund failed'],
    [{ status: 'needs_refund', refundedCents: 5000 }, 'Needs refund'],
  ] as const)('%o is labelled %s', (payment, label) => {
    expect(paymentLabel(payment, 'EUR')).toBe(label)
  })
})
