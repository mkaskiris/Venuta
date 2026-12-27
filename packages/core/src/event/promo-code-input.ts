import { z } from 'zod'
import { instant } from './event-input.ts'
import type { Discount } from './promo-code-rules.ts'
import { ticketTypeLimits } from './ticket-type-input.ts'

/** Limits shared by the schema and the promo code form. */
export const promoCodeLimits = {
  code: 40,
  maxTickets: 1_000_000,
}

const discount = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('percentage'), bp: z.number().int().min(1).max(10_000) }),
  z.object({
    kind: z.literal('amount'),
    cents: z.number().int().min(1).max(ticketTypeLimits.priceCents),
  }),
]) satisfies z.ZodType<Discount>

export const promoCodeText = z
  .string()
  .trim()
  // Checked before the capitals: "ß" would become "SS".
  .regex(/^[A-Za-z0-9_-]{2,40}$/)
  .toUpperCase()

/** What an owner or admin changes a promo code to. Unlike a new one, it may have ended already. */
export const promoCodeEdit = z
  .object({
    code: promoCodeText,
    discount: discount.nullable(),
    /** The Ticket Types it covers; null for all of them, also ones added later. */
    ticketTypeIds: z
      .array(z.string())
      .min(1)
      .transform((ids) => [...new Set(ids)])
      .nullable(),
    /** The most tickets it can be used for; null for no limit. */
    maxTickets: z.number().int().min(1).max(promoCodeLimits.maxTickets).nullable(),
    startsAt: instant.nullable(),
    endsAt: instant.nullable(),
  })
  .refine(({ startsAt, endsAt }) => !startsAt || !endsAt || endsAt > startsAt, {
    path: ['endsAt'],
  })

/** What an owner or admin enters for a new promo code. Its start and end are instants. */
export const promoCodeInput = promoCodeEdit.refine(({ endsAt }) => !endsAt || endsAt > new Date(), {
  path: ['endsAt'],
})

export type PromoCodeInput = z.output<typeof promoCodeInput>
