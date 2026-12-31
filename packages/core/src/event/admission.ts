import { z } from 'zod'
import { sessionLimits } from './session-input.ts'

/**
 * What a ticket admits to: the whole Event, some of its days, or a number of Sessions its Buyer
 * picks. Days are the Event's day numbers, or dates where people see them. `listed` are the ids of
 * the only chosen Sessions it covers: absent for any, and empty for none.
 */
export type Admission<Day extends number | string = number> = (
  | { kind: 'event' }
  | { kind: 'days'; days: Day[] }
  | { kind: 'sessions'; count: number }
) & { listed?: string[] }

export const maxSessionsOfTicket = 20

/**
 * What a ticket admits to as its Buyer saw it, with dates, so an Event moved since they were read
 * can't turn a Saturday ticket into a Friday one. Deleting Sessions can have emptied its list.
 */
export const seenAdmission = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('event') }),
    z.object({
      kind: z.literal('days'),
      days: z.array(z.iso.date()).min(1).max(sessionLimits.day),
    }),
    z.object({
      kind: z.literal('sessions'),
      count: z.number().int().min(1).max(maxSessionsOfTicket),
    }),
  ])
  .and(z.object({ listed: z.array(z.string()).exactOptional() })) satisfies z.ZodType<
  Admission<string>
>

/** The same as an organizer sets it: a list has at least one Session, and as many as the Buyer picks. */
export const admissionInput = seenAdmission.refine(
  (admits) =>
    !admits.listed ||
    new Set(admits.listed).size >= (admits.kind === 'sessions' ? admits.count : 1),
  { path: ['listed'] },
)
