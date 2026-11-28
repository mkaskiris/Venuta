import { z } from 'zod'

/**
 * Countries an Org's Stripe account can be in: Stripe's Connect country specs
 * for this platform (`GET /v1/country_specs`). Stripe needs one to create the
 * account and never lets it change.
 */
export const paymentCountries = [
  'AE',
  'AT',
  'AU',
  'BE',
  'BG',
  'BR',
  'CA',
  'CH',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GB',
  'GI',
  'GR',
  'HK',
  'HR',
  'HU',
  'IE',
  'IN',
  'IT',
  'JP',
  'LI',
  'LT',
  'LU',
  'LV',
  'MT',
  'MX',
  'MY',
  'NL',
  'NO',
  'NZ',
  'PL',
  'PT',
  'RO',
  'SE',
  'SG',
  'SI',
  'SK',
  'TH',
  'US',
] as const

/** An ISO 3166-1 alpha-2 code from `paymentCountries`. */
export const paymentCountry = z.enum(paymentCountries)

export type PaymentCountry = z.infer<typeof paymentCountry>
