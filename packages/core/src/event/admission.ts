import { z } from 'zod'
import { sessionLimits } from './session-input.ts'

/**
 * What a ticket admits to: the whole Event, some of its days, or a number of Sessions its Buyer
 * picks. Days are the Event's day numbers, or dates where people see them.
 */
export type Admission<Day extends number | string = number> =
  | { kind: 'event' }
  | { kind: 'days'; days: Day[] }
  | { kind: 'sessions'; count: number }

export const maxSessionsOfTicket = 20

/** What a ticket admits to, with dates, so an Event moved since they were read can't turn a Saturday ticket into a Friday one. */
export const admissionInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('event') }),
  z.object({
    kind: z.literal('days'),
    days: z.array(z.iso.date()).min(1).max(sessionLimits.day),
  }),
  z.object({
    kind: z.literal('sessions'),
    count: z.number().int().min(1).max(maxSessionsOfTicket),
  }),
]) satisfies z.ZodType<Admission<string>>
