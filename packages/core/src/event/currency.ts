import { z } from 'zod'

/** ISO 4217 codes an Event and its Orders may be in. */
export const currencies = ['EUR', 'GBP', 'USD'] as const

export const currency = z.enum(currencies)

export type Currency = z.infer<typeof currency>

/** A new Event's currency: the Stripe account's `default_currency` (lowercase) when listed, else EUR. */
export function defaultCurrencyOf(accountCurrency: string | null): Currency {
  const parsed = currency.safeParse(accountCurrency?.toUpperCase())
  return parsed.success ? parsed.data : 'EUR'
}

/** The currency's decimal places, as `Intl` knows them (2 for EUR, 0 for JPY). */
function fractionDigitsOf(code: Currency): number {
  const { maximumFractionDigits } = new Intl.NumberFormat('en', {
    style: 'currency',
    currency: code,
  }).resolvedOptions()
  // Always set for the currency style; typed optional for other styles.
  return maximumFractionDigits ?? 2
}

/**
 * `text` such as "12.50" or "12,5" as an integer of 1/10^`decimals` units,
 * read digit by digit so no float rounding creeps in; undefined when it isn't
 * a plain non-negative number with at most `decimals` places.
 */
function parseDecimal(text: string, decimals: number): number | undefined {
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(text.trim())
  if (!match) return undefined
  const [, whole = '', fraction = ''] = match
  if (fraction.length > decimals) return undefined
  return Number(whole + fraction.padEnd(decimals, '0'))
}

/** `units` of 1/10^`decimals`, written as `parseDecimal` reads them, with every place. */
function decimalText(units: number, decimals: number): string {
  if (decimals === 0) return String(units)
  const digits = String(units).padStart(decimals + 1, '0')
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`
}

/** A price typed in `code`, such as "12.50", in minor units; undefined when it isn't one. */
export function parseMoney(text: string, code: Currency): number | undefined {
  return parseDecimal(text, fractionDigitsOf(code))
}

/** `minor` units of `code` as a form shows them for editing, such as "12.50". */
export function amountText(minor: number, code: Currency): string {
  return decimalText(minor, fractionDigitsOf(code))
}

/** `minor` units of `code` for display, in `locale`'s format, such as "€12.50". */
export function formatMoney(minor: number, code: Currency, locale?: string): string {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency: code })
  return format.format(minor / 10 ** fractionDigitsOf(code))
}

/** A VAT rate typed as a percentage, such as "19.5", in basis points; undefined when it isn't one. */
export function parseVatRate(text: string): number | undefined {
  return parseDecimal(text, 2)
}

/** A VAT rate in basis points as a percentage without trailing zeros, such as "19.5". */
export function vatRateText(bp: number): string {
  return decimalText(bp, 2).replace(/\.?0+$/, '')
}
