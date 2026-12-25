import type { EventDetails } from '@venuta/db/event/event.repository'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { type EventStatus, statusBefore } from './event-status.ts'

// Rules can't import @venuta/db, so they write the statuses out; tsc fails here when they drift.
expectTypeOf<EventStatus>().toEqualTypeOf<EventDetails['status']>()

describe('statusBefore', () => {
  it.each([
    ['published', 'draft'],
    ['draft', 'published'],
  ] as const)('moves an Event to %s only from %s', (to, from) => {
    expect(statusBefore(to)).toBe(from)
  })
})
