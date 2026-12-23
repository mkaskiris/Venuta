import { describe, expect, it } from 'vitest'
import { lastDayOf, sessionDate } from './agenda.ts'
import { byAgendaOrder, endsNextDay } from './agenda-order.ts'

const athens = (startsAt: string, endsAt = startsAt) => ({
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
  timeZone: 'Europe/Athens',
})

describe('sessionDate', () => {
  it.each([
    ['Day 1 is the start date', '2027-05-07T06:00:00Z', 1, '2027-05-07'],
    ['Day 0 is the day before', '2027-05-01T06:00:00Z', 0, '2027-04-30'],
    // 00:30 in Athens, still the day before in UTC.
    ['a start just after midnight', '2027-05-06T21:30:00Z', 1, '2027-05-07'],
    // 23:30 in Athens the day before the clocks change on 28 March 2027 and 31 October 2027.
    ['the day the clocks go forward', '2027-03-27T21:30:00Z', 2, '2027-03-28'],
    ['the day after they went forward', '2027-03-27T21:30:00Z', 3, '2027-03-29'],
    ['the day the clocks go back', '2027-10-30T20:30:00Z', 2, '2027-10-31'],
    ['the day after they went back', '2027-10-30T20:30:00Z', 3, '2027-11-01'],
    ['the last day a Session may have', '2027-01-01T10:00:00Z', 1000, '2029-09-26'],
  ])('%s', (_, startsAt, day, date) => {
    expect(sessionDate(athens(startsAt), day)).toBe(date)
  })

  it("reads the start in the Event's own time zone", () => {
    const startsAt = new Date('2027-05-07T02:00:00Z')

    expect(sessionDate({ startsAt, timeZone: 'America/New_York' }, 1)).toBe('2027-05-06')
    expect(sessionDate({ startsAt, timeZone: 'Asia/Tokyo' }, 1)).toBe('2027-05-07')
  })
})

describe('lastDayOf', () => {
  it.each([
    ['one day', '2027-05-07T06:00:00Z', '2027-05-07T14:00:00Z', 1],
    ['one that ends at midnight', '2027-05-07T15:00:00Z', '2027-05-07T21:00:00Z', 1],
    ['one that ends after midnight', '2027-05-07T15:00:00Z', '2027-05-07T23:00:00Z', 2],
    ['three days across a clock change', '2027-03-27T06:00:00Z', '2027-03-29T14:00:00Z', 3],
  ])('%s', (_, startsAt, endsAt, last) => {
    expect(lastDayOf(athens(startsAt, endsAt))).toBe(last)
  })
})

it.each([
  ['09:00', '10:30', false],
  ['22:00', '01:00', true],
  ['23:30', '00:00', true],
])('a Session from %s to %s ends the next day: %s', (startsAt, endsAt, nextDay) => {
  expect(endsNextDay({ startsAt, endsAt })).toBe(nextDay)
})

it('lists Sessions by day, then start, then title', () => {
  const session = (day: number, startsAt: string, title: string) => ({
    id: title,
    day,
    startsAt,
    endsAt: '23:59',
    title,
  })

  const sorted = [
    session(10, '09:00', 'Closing'),
    session(2, '08:00', 'Breakfast'),
    session(1, '10:00', 'Workshop'),
    session(1, '10:00', 'keynote'),
    session(1, '09:00', 'Welcome'),
    session(0, '19:00', 'Dinner'),
  ].sort(byAgendaOrder)

  expect(sorted.map(({ title }) => title)).toEqual([
    'Dinner',
    'Welcome',
    'keynote',
    'Workshop',
    'Breakfast',
    'Closing',
  ])
})
