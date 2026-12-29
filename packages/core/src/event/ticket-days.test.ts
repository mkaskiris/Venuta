import { describe, expect, it } from 'vitest'
import { admittedDates, coversNow, daysOfEvent, ticketDates } from './ticket-days.ts'

const inAthens = (startsAt: string, endsAt: string) => ({
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
  timeZone: 'Europe/Athens',
})

// Friday 12 to Sunday 14 March 2027, two hours ahead of UTC.
const craftDays = inAthens('2027-03-12T07:00:00Z', '2027-03-14T16:00:00Z')

describe('coversNow', () => {
  it.each([
    ['the evening before', '2027-03-12T21:59:00Z', false],
    ['from midnight', '2027-03-12T22:00:00Z', true],
    ['during the day', '2027-03-13T10:00:00Z', true],
    ['at 05:59 the next morning', '2027-03-14T03:59:00Z', true],
    ['at 06:00 the next morning', '2027-03-14T04:00:00Z', false],
  ])('a ticket for Day 2, %s', (_, now, covers) => {
    expect(coversNow([2], craftDays, new Date(now))).toBe(covers)
  })

  it('takes the tickets of both days between midnight and 06:00', () => {
    const now = new Date('2027-03-14T01:00:00Z')

    expect([[1], [2], [3]].map((days) => coversNow(days, craftDays, now))).toEqual([
      false,
      true,
      true,
    ])
  })

  it.each([
    // The clocks go forward at 03:00 on Sunday 28 March 2027: 06:00 is 03:00 UTC, not 04:00.
    ['forward', '2027-03-27T07:00:00Z', '2027-03-28T02:59:00Z', '2027-03-28T03:00:00Z'],
    // And back at 04:00 on Sunday 31 October 2027: 06:00 is 04:00 UTC, not 03:00.
    ['back', '2027-10-30T06:00:00Z', '2027-10-31T03:59:00Z', '2027-10-31T04:00:00Z'],
  ])('ends Day 1 at 06:00 on the night the clocks go %s', (_, startsAt, before, at) => {
    const event = inAthens(startsAt, startsAt)

    expect(coversNow([1], event, new Date(before))).toBe(true)
    expect(coversNow([1], event, new Date(at))).toBe(false)
  })

  it('covers every day with a ticket for the whole Event, also before it starts', () => {
    expect(coversNow(null, craftDays, new Date('2027-03-01T00:00:00Z'))).toBe(true)
  })
})

it('offers the days from the date an Event starts to the date it ends', () => {
  expect(daysOfEvent(craftDays)).toEqual([1, 2, 3])
})

it.each([
  ['drops the days a shortened Event lost', [2, 3], ['2027-03-13']],
  ['keeps them all when it lost every one', [3, 4], ['2027-03-14', '2027-03-15']],
])('admittedDates %s', (_, days, dates) => {
  const shortened = { ...craftDays, endsAt: new Date('2027-03-13T16:00:00Z') }

  expect(admittedDates(days, shortened)).toEqual(dates)
  expect(ticketDates(days, shortened)).toEqual({ first: dates[0], last: dates.at(-1) })
})

describe('ticketDates', () => {
  const night = inAthens('2027-03-12T20:00:00Z', '2027-03-13T02:00:00Z')

  it.each([
    ['one day', [2], craftDays, '2027-03-13', '2027-03-13'],
    ['the first and last of several', [1, 3], craftDays, '2027-03-12', '2027-03-14'],
    ['the whole Event', null, craftDays, '2027-03-12', '2027-03-14'],
    ['one night, not the morning it ends on', null, night, '2027-03-12', '2027-03-12'],
    [
      'a night that starts after midnight',
      null,
      inAthens('2027-03-12T23:00:00Z', '2027-03-13T02:00:00Z'),
      '2027-03-13',
      '2027-03-13',
    ],
  ])('%s', (_, days, event, first, last) => {
    expect(ticketDates(days, event)).toEqual({ first, last })
  })
})
