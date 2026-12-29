import { describe, expect, it } from 'vitest'
import { eventSales, saleState, type TicketSales } from './ticket-sales.ts'

const now = new Date('2027-03-05T08:00:00Z')
const before = new Date(now.getTime() - 1)
const after = new Date(now.getTime() + 1)
const later = new Date(now.getTime() + 2)

describe('saleState', () => {
  const always = { salesStartAt: null, salesEndAt: null }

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
    expect(saleState({ ...always, ...period }, { endsAt }, now)).toEqual(expected)
  })
})

describe('eventSales', () => {
  const offer = (sales: TicketSales, hasRoom = true) => ({ sales, hasRoom })
  const onSale = offer({ state: 'on_sale' })
  const soldOut = offer({ state: 'sold_out' }, false)
  const ended = offer({ state: 'ended' })
  const opens = (startsAt: Date, hasRoom = true) => offer({ state: 'scheduled', startsAt }, hasRoom)

  it.each([
    ['on sale while any is', [ended, opens(before), soldOut, onSale], { state: 'on_sale' }],
    [
      'opening with the first to open',
      [soldOut, opens(later), opens(after)],
      { state: 'scheduled', startsAt: after },
    ],
    [
      'opening with the first that has places',
      [opens(after, false), opens(later)],
      { state: 'scheduled', startsAt: later },
    ],
    ['sold out when only an ended one is left beside it', [ended, soldOut], { state: 'sold_out' }],
    [
      'sold out when none left to open has places',
      [ended, opens(after, false)],
      { state: 'sold_out' },
    ],
    ['ended when all are', [ended, ended], { state: 'ended' }],
  ])('is %s', (_, types, expected) => {
    expect(eventSales(types)).toEqual(expected)
  })
})
