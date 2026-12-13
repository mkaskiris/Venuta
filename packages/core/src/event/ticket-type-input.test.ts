import { describe, expect, it } from 'vitest'
import { ticketTypeInput } from './ticket-type-input.ts'

const valid = {
  name: 'Early bird',
  description: 'Main stage',
  priceCents: 12100,
  vatRateBp: 2100,
  capacity: 50,
}

describe('ticketTypeInput', () => {
  it.each([
    ['a free one at 0% VAT with no limit', { priceCents: 0, vatRateBp: 0, capacity: null }],
    ['a VAT rate of 100%', { vatRateBp: 10_000 }],
  ])('accepts %s', (_, change) => {
    expect(ticketTypeInput.parse({ ...valid, ...change })).toEqual({ ...valid, ...change })
  })

  it.each([
    ['a description over 500 characters', { description: 'a'.repeat(501) }, 'description'],
    ['a blank name', { name: '  ' }, 'name'],
    ['a negative price', { priceCents: -1 }, 'priceCents'],
    ['a fractional price', { priceCents: 12.5 }, 'priceCents'],
    ['a VAT rate over 100%', { vatRateBp: 10_001 }, 'vatRateBp'],
    ['a capacity of 0', { capacity: 0 }, 'capacity'],
  ])('rejects %s', (_, change, path) => {
    const result = ticketTypeInput.safeParse({ ...valid, ...change })
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path])
  })
})
