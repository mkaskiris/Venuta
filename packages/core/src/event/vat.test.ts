import { describe, expect, it } from 'vitest'
import { vatAmountCents } from './vat.ts'

describe('vatAmountCents', () => {
  it.each([
    // price incl. VAT, rate, VAT in it
    [12100, 2100, 2100],
    [1000, 2100, 174], // 173.55…
    [1000, 1950, 163], // 163.18…
    [119, 1900, 19],
    [1, 2100, 0], // 0.17…
    [3, 2100, 1], // 0.52…
    [2000, 0, 0],
    [0, 2100, 0],
    [5000, 10000, 2500],
  ])('takes %i cents at %i bp to hold %i cents of VAT', (price, rate, vat) => {
    expect(vatAmountCents(price, rate)).toBe(vat)
  })
})
