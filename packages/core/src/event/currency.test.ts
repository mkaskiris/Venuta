import { describe, expect, it } from 'vitest'
import {
  amountText,
  defaultCurrencyOf,
  formatMoney,
  parseMoney,
  parsePercentage,
  percentageText,
} from './currency.ts'

describe('parseMoney', () => {
  it.each([
    ['12.50', 1250],
    ['12,50', 1250],
    ['12.5', 1250],
    ['12', 1200],
    [' 0 ', 0],
    ['0.10', 10],
    ['0.29', 29], // 0.29 * 100 is 28.999999999999996 as floats
    ['19.99', 1999],
    ['1000000', 100_000_000],
  ])('reads %j as %i minor units', (text, minor) => {
    expect(parseMoney(text)).toBe(minor)
  })

  it.each(['', 'abc', '-1', '12.505', '1,000.00', '12.', '.5', '1e3'])('refuses %j', (text) => {
    expect(parseMoney(text)).toBeUndefined()
  })
})

describe('amountText', () => {
  it.each([
    [1250, '12.50'],
    [5, '0.05'],
    [0, '0.00'],
  ])('writes %i minor units as %j, which parseMoney reads back', (minor, text) => {
    expect(amountText(minor)).toBe(text)
    expect(parseMoney(text)).toBe(minor)
  })
})

describe('formatMoney', () => {
  it.each([
    [1250, 'EUR', '€12.50'],
    [1999, 'USD', '$19.99'],
    [100_000, 'GBP', '£1,000.00'],
  ] as const)('shows %i minor units of %s as %j', (minor, currency, shown) => {
    expect(formatMoney(minor, currency, 'en')).toBe(shown)
  })
})

describe('a percentage', () => {
  it.each([
    ['21', 2100],
    ['19.5', 1950],
    ['5,5', 550],
    ['0', 0],
    ['100', 10000],
  ])('reads %j%% as %i basis points', (text, bp) => {
    expect(parsePercentage(text)).toBe(bp)
  })

  it.each(['', '21.555', '-5', 'x'])('refuses %j', (text) => {
    expect(parsePercentage(text)).toBeUndefined()
  })

  it.each([
    [2100, '21'],
    [1950, '19.5'],
    [550, '5.5'],
    [0, '0'],
    [1, '0.01'],
  ])('writes %i basis points as %j', (bp, text) => {
    expect(percentageText(bp)).toBe(text)
  })
})

describe('defaultCurrencyOf', () => {
  it.each([
    ['gbp', 'GBP'],
    ['usd', 'USD'],
    ['eur', 'EUR'],
    ['chf', 'EUR'],
    [null, 'EUR'],
  ] as const)("takes %j, the Stripe account's default currency, as %s", (account, currency) => {
    expect(defaultCurrencyOf(account)).toBe(currency)
  })
})
