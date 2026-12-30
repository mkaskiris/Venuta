import { describe, expect, it } from 'vitest'
import { eventSales, saleState, type TicketSales, ticketSales } from './ticket-sales.ts'

const now = new Date('2027-03-05T08:00:00Z')
const before = new Date(now.getTime() - 1)
const after = new Date(now.getTime() + 1)
const later = new Date(now.getTime() + 2)

const eventUntil = (endsAt: Date) => ({
  startsAt: before,
  endsAt,
  timeZone: 'UTC',
  agendaPublishedAt: null,
})

describe('saleState', () => {
  const always = { salesStartAt: null, salesEndAt: null, admits: { kind: 'event' } } as const

  it.each([
    ['on sale without a start or an end', {}, later, { state: 'on_sale' }],
    ['on sale from the exact start', { salesStartAt: now }, later, { state: 'on_sale' }],
    ['on sale until the end', { salesEndAt: after }, later, { state: 'on_sale' }],
    ['ended at the exact end', { salesEndAt: now }, later, { state: 'ended' }],
    [
      'scheduled until the start',
      { salesStartAt: after },
      later,
      { state: 'scheduled', startsAt: after },
    ],
    [
      'ended with the Event, whatever the end of sales',
      { salesEndAt: after },
      now,
      { state: 'ended' },
    ],
    [
      'ended with the Event, even before the start',
      { salesStartAt: after },
      now,
      { state: 'ended' },
    ],
    [
      'ended when the Event ends as sales start',
      { salesStartAt: after },
      after,
      { state: 'ended' },
    ],
    [
      'ended when the Event ends before the start',
      { salesStartAt: later },
      after,
      { state: 'ended' },
    ],
  ])('is %s', (_, period, endsAt, expected) => {
    expect(saleState({ ...always, ...period }, eventUntil(endsAt), now)).toEqual(expected)
  })
})

describe('saleState of a day ticket', () => {
  // Friday 12 to Sunday 14 March 2027 in Athens, two hours ahead of UTC.
  const event = {
    startsAt: new Date('2027-03-12T07:00:00Z'),
    endsAt: new Date('2027-03-14T16:00:00Z'),
    timeZone: 'Europe/Athens',
  }
  const always = { salesStartAt: null, salesEndAt: null }

  it.each([
    ['on sale until its day ends at 06:00', [2], '2027-03-14T03:59:59Z', 'on_sale'],
    ['ended once its day has', [2], '2027-03-14T04:00:00Z', 'ended'],
    ['on sale until the last of its days ends', [1, 2], '2027-03-14T03:59:59Z', 'on_sale'],
    ['ended with the Event when that is first', [3], '2027-03-14T16:00:00Z', 'ended'],
    ['ended when the Event no longer has its days', [4, 5], '2027-03-01T00:00:00Z', 'ended'],
    ['on sale for a day the Event still has', [3, 4], '2027-03-14T15:00:00Z', 'on_sale'],
  ])('is %s', (_, days, at, state) => {
    expect(saleState({ ...always, admits: { kind: 'days', days } }, event, new Date(at))).toEqual({
      state,
    })
  })

  it('is ended when its last day ends before sales start', () => {
    const salesStartAt = new Date('2027-03-14T08:00:00Z')
    const now = new Date('2027-03-01T00:00:00Z')

    expect(
      saleState({ ...always, salesStartAt, admits: { kind: 'days', days: [1] } }, event, now),
    ).toEqual({ state: 'ended' })
  })
})

describe('ticketSales', () => {
  const always = { salesStartAt: null, salesEndAt: null, admits: { kind: 'event' } } as const

  it.each([
    ['sold out while on sale', {}, { state: 'sold_out' }],
    ['sold out before the start', { salesStartAt: after }, { state: 'sold_out' }],
    ['ended after the end', { salesEndAt: now }, { state: 'ended' }],
  ])('without places left is %s', (_, period, expected) => {
    expect(
      ticketSales({ ...always, ...period, hasRoom: false }, eventUntil(later), [], now),
    ).toEqual(expected)
  })

  const event = { ...eventUntil(new Date('2027-03-05T18:00:00Z')), agendaPublishedAt: before }
  const session = (startsAt: string, change: { entry?: 'open'; places?: number } = {}) => ({
    id: startsAt,
    day: 1,
    startsAt,
    endsAt: '17:00',
    entry: 'chosen' as const,
    places: null,
    chosenCount: 5,
    ...change,
  })
  const [nine, ten] = [session('09:00'), session('10:00')]
  const for2 = { ...always, admits: { kind: 'sessions', count: 2 }, hasRoom: true } as const
  const tooFew = { state: 'too_few_sessions' }

  it.each([
    ['on sale with two to pick', {}, event, [nine, ten], { state: 'on_sale' }],
    ['not with one started', {}, event, [session('07:00'), ten], tooFew],
    ['not with one full', {}, event, [nine, session('10:00', { places: 5 })], tooFew],
    [
      'not with one open to everyone',
      {},
      event,
      [nine, session('10:00', { entry: 'open' })],
      tooFew,
    ],
    [
      'not while the agenda is hidden',
      {},
      eventUntil(later),
      [nine, ten],
      { state: 'agenda_hidden' },
    ],
    [
      'scheduled first',
      { salesStartAt: after },
      eventUntil(later),
      [],
      { state: 'scheduled', startsAt: after },
    ],
  ])('for 2 Sessions is %s', (_, period, event, sessions, expected) => {
    expect(ticketSales({ ...for2, ...period }, event, sessions, now)).toEqual(expected)
  })
})

describe('eventSales', () => {
  const onSale: TicketSales = { state: 'on_sale' }
  const soldOut: TicketSales = { state: 'sold_out' }
  const ended: TicketSales = { state: 'ended' }
  const hidden: TicketSales = { state: 'agenda_hidden' }
  const tooFew: TicketSales = { state: 'too_few_sessions' }
  const opens = (startsAt: Date): TicketSales => ({ state: 'scheduled', startsAt })

  it.each([
    ['on sale while any is', [ended, opens(before), soldOut, onSale], onSale],
    ['opening with the first to open', [soldOut, opens(later), opens(after)], opens(after)],
    ['sold out when only an ended one is left beside it', [ended, soldOut], soldOut],
    ['ended when all are', [ended, ended], ended],
    ['waiting for the agenda when one does', [soldOut, hidden, ended], hidden],
    ['short of Sessions when only ended ones are beside it', [ended, tooFew], tooFew],
  ])('is %s', (_, types, expected) => {
    expect(eventSales(types)).toEqual(expected)
  })
})
