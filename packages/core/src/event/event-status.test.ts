import type { EventDetails } from '@venuta/db/event/event.repository'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { type EventStatus, nextStatus, statusBefore } from './event-status.ts'

// Rules can't import @venuta/db, so they write the statuses out; tsc fails here when they drift.
expectTypeOf<EventStatus>().toEqualTypeOf<EventDetails['status']>()

describe('nextStatus', () => {
  it.each([
    ['draft', 'published'],
    ['published', 'draft'],
    ['cancelled', null],
  ] as const)('moves a %s Event to %s', (from, to) => {
    expect(nextStatus(from)).toBe(to)
  })
})

describe('statusBefore', () => {
  it.each([
    ['published', 'draft'],
    ['draft', 'published'],
  ] as const)('moves an Event to %s only from %s', (to, from) => {
    expect(statusBefore(to)).toBe(from)
  })
})
