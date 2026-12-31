import { describe, expect, it } from 'vitest'
import type { Admission } from './admission.ts'
import {
  asksForSessions,
  choicesInOrder,
  offeredSessions,
  startingPicks,
} from './order-sessions.ts'

// Friday 12 to Sunday 14 March 2027, two hours ahead of UTC.
const craftDays = {
  startsAt: new Date('2027-03-12T07:00:00Z'),
  endsAt: new Date('2027-03-14T16:00:00Z'),
  timeZone: 'Europe/Athens',
}
const before = new Date('2027-03-01T00:00:00Z')

type Change = Partial<Parameters<typeof offeredSessions>[1][number]>

const session = (id: string, startsAt: string, endsAt: string, change: Change = {}) => ({
  id,
  title: id,
  room: null,
  day: 1,
  startsAt,
  endsAt,
  entry: 'chosen' as const,
  places: null,
  chosenCount: 0,
  ...change,
})

const whole: Admission = { kind: 'event' }
const offer = (sessions: ReturnType<typeof session>[], admits: Admission = whole) =>
  offeredSessions(admits, sessions, craftDays, before)

const pricing = session('pricing', '10:00', '12:00')
const interviews = session('interviews', '11:00', '13:00')

describe('an Order asks for Sessions', () => {
  it.each<[string, ReturnType<typeof session>[], Admission, boolean]>([
    ['when a ticket covers two at the same time', [pricing, interviews], whole, true],
    ['not when none overlap', [pricing, session('late', '12:00', '13:00')], whole, false],
    [
      'not for one open to everyone',
      [pricing, { ...interviews, entry: 'open' as const }],
      whole,
      false,
    ],
    [
      'not for one already full',
      [pricing, { ...interviews, places: 9, chosenCount: 9 }],
      whole,
      false,
    ],
    [
      'not on a day the ticket is not for',
      [pricing, interviews],
      { kind: 'days', days: [2] },
      false,
    ],
    [
      'not for one that is not on its list',
      [pricing, interviews],
      { kind: 'event', listed: ['pricing'] },
      false,
    ],
    ['not without an agenda', [], whole, false],
    ['always for a number of Sessions', [pricing], { kind: 'sessions', count: 1 }, true],
  ])('%s', (_, sessions, admits, asks) => {
    expect(asksForSessions([{ admits, sessions: offer(sessions, admits) }])).toBe(asks)
  })
})

it('asks again for a ticket with picks, also none, once nothing overlaps, but not without an agenda', () => {
  const sessions = offer([pricing])

  expect(asksForSessions([{ admits: whole, sessions, picks: [] }])).toBe(true)
  expect(asksForSessions([{ admits: whole, sessions: [], picks: ['pricing'] }])).toBe(false)
})

describe('the places left for one ticket of an Order', () => {
  const left = (change: Change, others: string[][]) =>
    choicesInOrder(offer([session('one', '10:00', '11:00', change)]), others).map(
      ({ refusal, placesLeft }) => [refusal, placesLeft],
    )

  it('are fewer by those its other tickets picked, and it is full once they took the last', () => {
    const three = { places: 24, chosenCount: 21 }

    expect(left(three, [])).toEqual([[null, 3]])
    expect(left(three, [['one'], [], ['one', 'two']])).toEqual([[null, 1]])
    expect(left(three, [['one'], ['one'], ['one']])).toEqual([['full', null]])
  })

  it('show once the Order itself makes them few', () => {
    expect(left({ places: 100, chosenCount: 94 }, [])).toEqual([[null, null]])
    expect(left({ places: 100, chosenCount: 94 }, [['one']])).toEqual([[null, 5]])
  })

  it('never show or run out without a limit', () => {
    expect(left({ chosenCount: 400 }, [['one'], ['one']])).toEqual([[null, null]])
  })

  it('are not told to visitors beyond what an Order can need', () => {
    expect(offer([session('one', '10:00', '11:00', { places: 500 })])).toMatchObject([{ left: 15 }])
  })
})

describe('what each ticket starts with', () => {
  const sessions = offer([
    pricing,
    interviews,
    session('last', '14:00', '15:00', { places: 1 }),
    session('talk', '16:00', '17:00'),
  ])

  it('are its automatic ones, the last place on the first ticket only', () => {
    const tickets = ['a', 'b'].map((key) => ({ key, admits: whole, sessions }))

    expect(startingPicks(tickets, {})).toEqual({ a: ['last', 'talk'], b: ['talk'] })
  })

  it('are the picks it had, also none, whose places a new ticket leaves alone', () => {
    const tickets = ['new', 'none', 'kept'].map((key) => ({ key, admits: whole, sessions }))

    expect(startingPicks(tickets, { none: [], kept: ['pricing', 'last'] })).toEqual({
      new: ['talk'],
      none: [],
      kept: ['pricing', 'last'],
    })
  })

  it('are none for a number of Sessions, unless that is all there are to pick', () => {
    const ticket = (count: number, listed?: string[]) => {
      const admits: Admission = { kind: 'sessions', count, ...(listed && { listed }) }
      return { key: 'a', admits, sessions: offer([pricing, interviews], admits) }
    }

    expect(startingPicks([ticket(1)], {})).toEqual({ a: [] })
    expect(startingPicks([ticket(2)], {})).toEqual({ a: ['pricing', 'interviews'] })
    expect(startingPicks([ticket(1, ['interviews'])], {})).toEqual({ a: ['interviews'] })
    expect(startingPicks([ticket(2)], { a: ['interviews'] })).toEqual({
      a: ['pricing', 'interviews'],
    })
    expect(startingPicks([ticket(1)], { a: [] })).toEqual({ a: [] })
  })
})
