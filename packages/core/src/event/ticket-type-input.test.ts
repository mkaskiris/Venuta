import { describe, expect, it } from 'vitest'
import { ticketTypeInput } from './ticket-type-input.ts'

const valid = {
  name: 'Early bird',
  description: 'Main stage',
  priceCents: 12100,
  vatRateBp: 2100,
  capacity: 50,
  admits: { kind: 'days', days: ['2027-03-12', '2027-03-13'] },
  salesStartAt: new Date('2027-02-01T08:00:00Z'),
  salesEndAt: new Date('2027-03-01T08:00:00Z'),
}

const pick = (count: number, listed: string[]) => ({ kind: 'sessions', count, listed })

describe('ticketTypeInput', () => {
  it.each([
    ['a free one at 0% VAT with no limit', { priceCents: 0, vatRateBp: 0, capacity: null }],
    ['a VAT rate of 100%', { vatRateBp: 10_000 }],
    ['one for the whole Event', { admits: { kind: 'event' } }],
    ['one for 1 Session', { admits: { kind: 'sessions', count: 1 } }],
    ['one for 20 Sessions', { admits: { kind: 'sessions', count: 20 } }],
    ['one with a list', { admits: { kind: 'event', listed: ['talk'] } }],
    ['one with as many on its list as it is for', { admits: pick(2, ['talk', 'lunch']) }],
    ['one always on sale', { salesStartAt: null, salesEndAt: null }],
    ['one with only a start of sales', { salesEndAt: null }],
    ['one with only an end of sales', { salesStartAt: null }],
  ])('accepts %s', (_, change) => {
    expect(ticketTypeInput.parse({ ...valid, ...change })).toEqual({ ...valid, ...change })
  })

  it.each([
    ['a description over 500 characters', { description: 'a'.repeat(501) }, 'description'],
    ['no days', { admits: { kind: 'days', days: [] } }, 'admits.days'],
    ['0 Sessions', { admits: { kind: 'sessions', count: 0 } }, 'admits.count'],
    ['21 Sessions', { admits: { kind: 'sessions', count: 21 } }, 'admits.count'],
    ['half a Session', { admits: { kind: 'sessions', count: 1.5 } }, 'admits.count'],
    ['an empty list', { admits: { kind: 'event', listed: [] } }, 'admits.listed'],
    ['fewer on its list than it is for', { admits: pick(2, ['talk', 'talk']) }, 'admits.listed'],
    ['a blank name', { name: '  ' }, 'name'],
    ['a negative price', { priceCents: -1 }, 'priceCents'],
    ['a fractional price', { priceCents: 12.5 }, 'priceCents'],
    ['a VAT rate over 100%', { vatRateBp: 10_001 }, 'vatRateBp'],
    ['a capacity of 0', { capacity: 0 }, 'capacity'],
    ['an end of sales at its start', { salesEndAt: valid.salesStartAt }, 'salesEndAt'],
    [
      'an end of sales before its start',
      { salesEndAt: new Date('2027-01-31T08:00:00Z') },
      'salesEndAt',
    ],
  ])('rejects %s', (_, change, path) => {
    const result = ticketTypeInput.safeParse({ ...valid, ...change })
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path])
  })
})
