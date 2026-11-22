import type { EventDetails } from '@venuta/db/event/event.repository'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { type EventStatus, nextStatuses, statusBefore } from './event-status.ts'

// Rules can't import @venuta/db, so they write the statuses out; tsc fails here when they drift.
expectTypeOf<EventStatus>().toEqualTypeOf<EventDetails['status']>()

describe('nextStatuses', () => {
  it.each([
    ['draft', ['published']],
    ['published', ['draft', 'cancelled']],
    ['cancelled', []],
  ] as const)('moves a %s Event to %j', (from, to) => {
    expect(nextStatuses(from)).toEqual(to)
  })
})

describe('statusBefore', () => {
  it.each([
    ['published', 'draft'],
    ['draft', 'published'],
    ['cancelled', 'published'],
  ] as const)('moves an Event to %s only from %s', (to, from) => {
    expect(statusBefore(to)).toBe(from)
  })
})
