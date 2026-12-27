import { describe, expect, it } from 'vitest'
import { type Discount, discountedPrice, promoCodeState } from './promo-code-rules.ts'

const percentage = (bp: number): Discount => ({ kind: 'percentage', bp })
const amount = (cents: number): Discount => ({ kind: 'amount', cents })

describe('discountedPrice', () => {
  it.each([
    ['20% off 35.00', 3500, percentage(2000), 2800],
    ['25% off 0.98, where 0.735 rounds up', 98, percentage(2500), 74],
    ['50% off 10.01, where 5.005 rounds up', 1001, percentage(5000), 501],
    ['33.33% off 10.00, where 6.667 rounds up', 1000, percentage(3333), 667],
    ['12.5% off 9.99, where 8.74125 rounds down', 999, percentage(1250), 874],
    ['0.01% off the highest price', 100_000_000, percentage(1), 99_990_000],
    ['100% off', 3500, percentage(10_000), 0],
    ['an amount', 3500, amount(1000), 2500],
    ['an amount above the price', 3500, amount(5000), 0],
    ['an amount that leaves 0.50', 3500, amount(3450), 50],
    ['an amount that leaves 0.49, which becomes free', 3500, amount(3451), 0],
    ['a percentage that leaves 0.01, which becomes free', 100, percentage(9900), 0],
    ['a free ticket', 0, percentage(2000), 0],
    ['no discount', 3500, null, 3500],
    ['no discount on a price below 0.50', 30, null, 30],
  ])('%s', (_, price, discount, expected) => {
    expect(discountedPrice(price, discount)).toBe(expected)
  })
})

describe('promoCodeState', () => {
  const now = new Date('2026-07-01T10:00:00Z')
  const before = new Date(now.getTime() - 1)
  const after = new Date(now.getTime() + 1)
  const unlimited = {
    turnedOffAt: null,
    startsAt: null,
    endsAt: null,
    maxTickets: null,
    usedCount: 0,
  }

  it.each([
    ['working without limits, however many used it', { usedCount: 500 }, 'working'],
    ['working inside its limits', { startsAt: before, endsAt: after, maxTickets: 1 }, 'working'],
    ['working from the exact start', { startsAt: now }, 'working'],
    ['scheduled until the start', { startsAt: after }, 'scheduled'],
    ['ended at the exact end', { endsAt: now }, 'ended'],
    ['used up at its limit', { maxTickets: 2, usedCount: 2 }, 'used_up'],
    ['used up before scheduled', { maxTickets: 2, usedCount: 2, startsAt: after }, 'used_up'],
    ['ended before used up', { endsAt: before, maxTickets: 2, usedCount: 2 }, 'ended'],
    [
      'off before all else',
      { turnedOffAt: before, endsAt: before, maxTickets: 2, usedCount: 2 },
      'off',
    ],
  ])('is %s', (_, change, state) => {
    expect(promoCodeState({ ...unlimited, ...change }, now)).toBe(state)
  })
})
