import { describe, expect, it } from 'vitest'
import { detailsDayPassed, detailsLastDay } from './details-close.ts'

const athens = (startsAt: string, detailsCloseDaysBefore: number | null) => ({
  startsAt: new Date(startsAt),
  timeZone: 'Europe/Athens',
  detailsCloseDaysBefore,
})

describe('when details close', () => {
  it.each([
    ['a week before', athens('2026-03-15T08:00:00Z', 7), '2026-03-08', '2026-03-08T22:00:00Z'],
    [
      'before a start just after midnight, still the day before in UTC',
      athens('2026-03-14T22:15:00Z', 7),
      '2026-03-08',
      '2026-03-08T22:00:00Z',
    ],
    // Athens moves from UTC+2 to UTC+3 on 29 March 2026.
    [
      'across a daylight saving change',
      athens('2026-03-30T07:00:00Z', 2),
      '2026-03-28',
      '2026-03-28T22:00:00Z',
    ],
    [
      'on the day the clocks change',
      athens('2026-03-30T07:00:00Z', 1),
      '2026-03-29',
      '2026-03-29T21:00:00Z',
    ],
    [
      'later once the Event is postponed',
      athens('2026-04-15T07:00:00Z', 7),
      '2026-04-08',
      '2026-04-08T21:00:00Z',
    ],
  ])('is the end of the day %s', (_, event, lastDay, closesAt) => {
    const closes = new Date(closesAt)
    expect(detailsLastDay(event)).toBe(lastDay)
    expect(detailsDayPassed(event, new Date(closes.getTime() - 1))).toBe(false)
    expect(detailsDayPassed(event, closes)).toBe(true)
  })

  it('has no day of its own without a number', () => {
    const event = athens('2026-03-15T08:00:00Z', null)
    expect(detailsLastDay(event)).toBeNull()
    expect(detailsDayPassed(event, new Date('2030-01-01T00:00:00Z'))).toBe(false)
  })
})
