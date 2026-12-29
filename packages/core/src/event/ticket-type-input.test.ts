import { describe, expect, it } from 'vitest'
import { ticketTypeInput } from './ticket-type-input.ts'

const valid = {
  name: 'Early bird',
  description: 'Main stage',
  priceCents: 12100,
  vatRateBp: 2100,
  capacity: 50,
  dates: ['2027-03-12', '2027-03-13'],
  salesStartAt: new Date('2027-02-01T08:00:00Z'),
  salesEndAt: new Date('2027-03-01T08:00:00Z'),
}

describe('ticketTypeInput', () => {
  it.each([
    ['a free one at 0% VAT with no limit', { priceCents: 0, vatRateBp: 0, capacity: null }],
    ['a VAT rate of 100%', { vatRateBp: 10_000 }],
    ['one for the whole Event', { dates: null }],
    ['one always on sale', { salesStartAt: null, salesEndAt: null }],
    ['one with only a start of sales', { salesEndAt: null }],
    ['one with only an end of sales', { salesStartAt: null }],
  ])('accepts %s', (_, change) => {
    expect(ticketTypeInput.parse({ ...valid, ...change })).toEqual({ ...valid, ...change })
  })

  it.each([
    ['a description over 500 characters', { description: 'a'.repeat(501) }, 'description'],
    ['no days', { dates: [] }, 'dates'],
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
