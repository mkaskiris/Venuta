import { describe, expect, it } from 'vitest'
import { daysUntil, timeProblems, toInstant, toWallClock } from './wall-clock'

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

describe('daysUntil: midnights between now and an instant, in a time zone', () => {
  // 23:30 on 20 May in Athens, still the 20th in New York.
  const now = new Date('2026-05-20T20:30:00Z')
  it.each([
    ['later the same day', '2026-05-20T20:45:00Z', zone, 0],
    ['half an hour on, past midnight', '2026-05-20T21:30:00Z', zone, 1],
    [
      'the same instant where it is still the same day',
      '2026-05-20T21:30:00Z',
      'America/New_York',
      0,
    ],
    ['over a change of the clocks', '2026-10-26T10:00:00Z', zone, 159],
  ])('%s', (_, instant, timeZone, days) => {
    expect(daysUntil(new Date(instant), timeZone, now)).toBe(days)
  })
})

describe('timeProblems: what the Event form says under its start and end', () => {
  const now = new Date('2026-07-01T07:00:00Z') // 10:00 in Athens
  const soon = '2026-07-02T10:00'
  it.each([
    ['nothing for an end in the future after the start', '2026-07-01T10:30', soon, {}],
    ['nothing for a start that has passed', '2026-06-30T10:00', '2026-07-01T10:01', {}],
    ['both blank', '', '', { startsAt: 'Add a start', endsAt: 'Add an end' }],
    ['an end before the start', soon, '2026-07-02T09:00', { endsAt: 'Must be after the start' }],
    ['an end at the start', soon, soon, { endsAt: 'Must be after the start' }],
    [
      'an end in the past, after the start',
      '2026-07-01T08:00',
      '2026-07-01T09:59',
      { endsAt: 'This is in the past' },
    ],
    ['a half-typed year', '0202-07-01T10:00', soon, { startsAt: 'Use a year from 1900 to 9000' }],
    ['a year too far', soon, '9999-07-01T10:00', { endsAt: 'Use a year from 1900 to 9000' }],
  ])('%s', (_, startsAt, endsAt, problems) => {
    expect(timeProblems({ startsAt, endsAt, timeZone: zone }, now)).toEqual(problems)
  })
})
