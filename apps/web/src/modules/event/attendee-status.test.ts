import { describe, expect, it } from 'vitest'
import { attendeeStatusLabel, canCancelAttendee } from './attendee-status'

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
