import { describe, expect, it } from 'vitest'
import { quantityLimit } from './order-input.ts'

describe('the quantity picker for a Ticket Type', () => {
  it.each([
    [null, 12, 10],
    [24, 2, 10],
    [5, 2, 3],
    [5, 5, 0],
  ] as const)('caps a capacity of %s with %i taken at %i', (capacity, registeredCount, limit) => {
    expect(quantityLimit({ capacity, registeredCount })).toBe(limit)
  })
})
