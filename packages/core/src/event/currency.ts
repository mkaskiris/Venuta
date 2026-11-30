import { z } from 'zod'

/** ISO 4217 codes an Order may be in. Each has 2 decimal places, so `_cents` amounts stay exact. */
export const currencies = ['EUR', 'GBP', 'USD'] as const

export const currency = z.enum(currencies)

export type Currency = z.infer<typeof currency>
