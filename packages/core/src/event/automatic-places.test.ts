import { describe, expect, it } from 'vitest'
import { automaticPlaces } from './automatic-places.ts'

// Friday 12 to Sunday 14 March 2027, two hours ahead of UTC.
const craftDays = {
  startsAt: new Date('2027-03-12T07:00:00Z'),
  endsAt: new Date('2027-03-14T16:00:00Z'),
  timeZone: 'Europe/Athens',
}
const before = new Date('2027-03-01T00:00:00Z')

type Change = Partial<Parameters<typeof automaticPlaces>[1][number]>

const session = (id: string, startsAt: string, endsAt: string, change: Change = {}) => ({
  id,
  day: 1,
  startsAt,
  endsAt,
  entry: 'chosen' as const,
  places: null,
  chosenCount: 0,
  ...change,
})

const placesIn = (
  sessions: Parameters<typeof automaticPlaces>[1],
  days: number[] | null = null,
  now = before,
) => automaticPlaces(days, sessions, craftDays, now).map(({ id }) => id)

describe('automaticPlaces', () => {
  it('are in every chosen Session the ticket covers, with or without a limit', () => {
    const agenda = [
      session('friday', '09:00', '10:00'),
      session('lunch', '12:00', '13:00', { entry: 'open' }),
      session('saturday', '09:00', '10:00', { day: 2, places: 24, chosenCount: 23 }),
      session('sunday', '09:00', '10:00', { day: 3 }),
    ]

    expect(placesIn(agenda)).toEqual(['friday', 'saturday', 'sunday'])
    expect(placesIn(agenda, [2, 3])).toEqual(['saturday', 'sunday'])
  })

  it('are in none on a day the Event no longer has', () => {
    const agenda = [
      session('sunday', '09:00', '10:00', { day: 3 }),
      session('lost', '09:00', '10:00', { day: 4 }),
    ]

    expect(placesIn(agenda, [3, 4])).toEqual(['sunday'])
  })

  it.each([
    ['at the same time', ['10:00', '11:00'], ['10:00', '11:00'], false],
    ['partly', ['10:00', '11:00'], ['10:59', '12:00'], false],
    ['one inside the other', ['10:00', '13:00'], ['11:00', '12:00'], false],
    ['one starting as the other ends', ['10:00', '11:00'], ['11:00', '12:00'], true],
    ['past midnight', ['22:00', '01:00'], ['23:30', '02:00'], false],
  ] as const)('two Sessions %s', (_, [a, b], [c, d], both) => {
    expect(placesIn([session('one', a, b), session('two', c, d)])).toEqual(
      both ? ['one', 'two'] : [],
    )
  })

  it.each([
    ['00:30', '02:00', false],
    ['01:00', '02:00', true],
  ])('one until 01:00 and one at %s on the next day', (startsAt, endsAt, both) => {
    const party = session('party', '22:00', '01:00')
    const after = session('after', startsAt, endsAt, { day: 2 })

    expect(placesIn([after, party])).toEqual(both ? ['after', 'party'] : [])
  })

  it.each<[string, Change]>([
    ['is full', { places: 24, chosenCount: 24 }],
    ['is open to everyone', { entry: 'open' }],
    ['is on a day the ticket is not for', { day: 2 }],
  ])('are in none that %s, which then rivals no other', (_, change) => {
    const agenda = [session('rival', '09:00', '11:00', change), session('talk', '10:00', '11:00')]

    expect(placesIn(agenda, [1])).toEqual(['talk'])
  })

  it('are in none that has started by its clock time at the Event', () => {
    const agenda = [session('nine', '09:00', '12:00'), session('ten', '10:00', '11:00')]

    expect(placesIn(agenda, null, new Date('2027-03-12T06:59:59Z'))).toEqual([])
    expect(placesIn(agenda, null, new Date('2027-03-12T07:00:00Z'))).toEqual(['ten'])
    expect(placesIn(agenda, null, new Date('2027-03-12T08:00:00Z'))).toEqual([])
  })
})
