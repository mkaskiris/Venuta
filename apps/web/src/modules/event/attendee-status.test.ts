import { describe, expect, it } from 'vitest'
import { attendeeName, attendeeStatus, canCancelAttendee, paymentLabel } from './attendee-status'

describe('a Registration in the attendee list', () => {
  it.each([
    ['Ada', 'Ada'],
    [null, 'Unnamed attendee'],
  ] as const)('labels the attendee %s as %s', (name, label) => {
    expect(attendeeName({ name })).toBe(label)
  })

  it.each([
    ['pending', 12100, 'paymentPending', false],
    ['active', 4950, 'paid', true],
    ['active', 0, 'free', true],
    ['cancelled', 1005, 'cancelled', false],
    ['cancelled', 0, 'cancelled', false],
  ] as const)('%s at %i cents shows as %s; an organizer may cancel it: %s', (status, priceCents, shown, cancellable) => {
    expect(attendeeStatus({ status, priceCents })).toBe(shown)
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
