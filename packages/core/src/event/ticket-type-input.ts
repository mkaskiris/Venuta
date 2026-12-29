import { z } from 'zod'
import { instant, text } from './event-input.ts'
import { sessionLimits } from './session-input.ts'
import { ticketLooks } from './ticket-look.ts'

/** Limits shared by the schema and the Ticket Type form. */
export const ticketTypeLimits = {
  name: 120,
  description: 500,
  /** Minor units: 1,000,000.00 in a two-decimal currency. */
  priceCents: 100_000_000,
  capacity: 1_000_000,
}

/** What an owner or admin enters for a Ticket Type. Price and VAT rate are integers: minor units and basis points. */
export const ticketTypeInput = z
  .object({
    name: text(ticketTypeLimits.name),
    description: z.string().trim().max(ticketTypeLimits.description).default(''),
    priceCents: z.number().int().min(0).max(ticketTypeLimits.priceCents),
    /** 0–100%: the bound only catches typos such as 210 for 21. */
    vatRateBp: z.number().int().min(0).max(10_000),
    /** The most Registrations it takes; null for no limit. */
    capacity: z.number().int().min(1).max(ticketTypeLimits.capacity).nullable(),
    /** Left out, a new Ticket Type gets the next look and a stored one keeps its own. */
    look: z.enum(ticketLooks).optional(),
    /** Null to sell from when the Event is Published, and until it ends. */
    salesStartAt: instant.nullable(),
    salesEndAt: instant.nullable(),
    /** Not day numbers, so an Event moved since the form opened can't turn a Saturday ticket into a Friday one. */
    dates: z.array(z.iso.date()).min(1).max(sessionLimits.day).nullable(),
  })
  .refine(
    ({ salesStartAt, salesEndAt }) => !salesStartAt || !salesEndAt || salesEndAt > salesStartAt,
    { path: ['salesEndAt'] },
  )

export type TicketTypeInput = z.output<typeof ticketTypeInput>

/** The Ticket Type every new Event gets. */
export const newEventTicketType = {
  name: 'General admission',
  priceCents: 0,
  look: 'aurora',
} as const satisfies Partial<TicketTypeInput>
