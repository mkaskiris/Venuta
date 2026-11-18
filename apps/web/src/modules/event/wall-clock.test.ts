import { describe, expect, it } from 'vitest'
import { toInstant, toWallClock } from './wall-clock'

// Athens moves its clocks from 03:00 to 04:00 on 29 March 2026 (UTC+2 → UTC+3)
// and from 04:00 back to 03:00 on 25 October 2026.
const zone = 'Europe/Athens'

describe('toInstant: a wall-clock time in a time zone', () => {
  it.each([
    ['in winter', '2026-01-15T10:00', '2026-01-15T08:00:00.000Z'],
    ['in summer', '2026-07-01T10:00', '2026-07-01T07:00:00.000Z'],
    ['just before the clocks go forward', '2026-03-29T02:59', '2026-03-29T00:59:00.000Z'],
    [
      'skipped by the clocks going forward, as the hour after',
      '2026-03-29T03:30',
      '2026-03-29T01:30:00.000Z',
    ],
    [
      'repeated by the clocks going back, as its first time',
      '2026-10-25T03:30',
      '2026-10-25T00:30:00.000Z',
    ],
    ['just after the repeated hour', '2026-10-25T04:00', '2026-10-25T02:00:00.000Z'],
  ])('is the right instant %s', (_, wallClock, instant) => {
    expect(toInstant(wallClock, zone).toISOString()).toBe(instant)
  })

  it('reads the same wall-clock time in another zone as another instant', () => {
    expect(toInstant('2026-07-01T10:00', 'America/New_York').toISOString()).toBe(
      '2026-07-01T14:00:00.000Z',
    )
  })

  it('refuses a date not on the calendar', () => {
    expect(() => toInstant('2026-02-30T10:00', zone)).toThrow(RangeError)
  })
})

describe('toWallClock: an instant in a time zone', () => {
  it.each([
    ['2026-01-15T08:00:00Z', '2026-01-15T10:00'],
    ['2026-03-29T01:30:00Z', '2026-03-29T04:30'],
    ['2026-10-25T00:30:00Z', '2026-10-25T03:30'],
    ['2026-10-25T01:30:00Z', '2026-10-25T03:30'],
  ])('shows %s as %s', (instant, wallClock) => {
    expect(toWallClock(new Date(instant), zone)).toBe(wallClock)
  })
})
