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
    [3, 10000, 2], // exactly 1.5: half up
    [1, 10000, 1], // exactly 0.5: half up
  ])('takes %i cents at %i bp to hold %i cents of VAT', (price, rate, vat) => {
    expect(vatAmountCents(price, rate)).toBe(vat)
  })

  const prices = [0, 1, 2, 3, 99, 100, 119, 999, 1000, 1999, 12_345, 99_999, 1_000_000]
  const rates = [0, 1, 500, 550, 700, 1000, 1950, 2000, 2100, 2500, 10000]
  it.each(
    rates,
  )('at %i bp, net + VAT is the price and VAT is within half a cent of exact', (rate) => {
    for (const price of prices) {
      const vat = vatAmountCents(price, rate)
      const net = price - vat
      expect(net + vat).toBe(price)
      // |vat - price·rate/(10000+rate)| <= 1/2, kept in integers
      expect(Math.abs(2 * vat * (10_000 + rate) - 2 * price * rate)).toBeLessThanOrEqual(
        10_000 + rate,
      )
    }
  })
})
