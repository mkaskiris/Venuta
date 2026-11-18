import { describe, expect, it } from 'vitest'
import { statusMove } from './event-status.ts'

describe('statusMove', () => {
  it.each([
    ['draft', 'published'],
    ['published', 'draft'],
  ] as const)('moves a %s Event to %s', (from, to) => {
    expect(statusMove(from, to)).toEqual({ ok: true, value: { from, to } })
  })

  it.each([
    ['draft', 'draft'],
    ['published', 'published'],
    ['cancelled', 'published'],
    ['cancelled', 'draft'],
  ] as const)('refuses to move a %s Event to %s', (from, to) => {
    expect(statusMove(from, to)).toEqual({ ok: false, reason: 'EVENT_STATUS_CONFLICT' })
  })
})
