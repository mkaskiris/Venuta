import { z } from 'zod'
import { admissionInput } from './admission.ts'
import { ticketAnswers } from './answer-input.ts'

const shownTime = z.iso.datetime().pipe(z.coerce.date())
export const orderTimes = z.object({ startsAt: shownTime, endsAt: shownTime })
export type OrderTimes = z.infer<typeof orderTimes>

export const maxTicketsPerOrder = 10

/** A Session as the Buyer saw it when they chose it. */
const seenSession = z.object({
  id: z.string(),
  day: z.number(),
  startsAt: z.string(),
  endsAt: z.string(),
})
export type SeenSession = z.infer<typeof seenSession>

const seenAdmission = admissionInput.and(z.object({ listed: z.array(z.string()).exactOptional() }))

/** A named ticket's Attendee, as the Buyer types them. */
export const ticketAttendee = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
})

export const orderTickets = z
  .array(
    z
      .object({
        attendees: z.array(ticketAttendee).max(maxTicketsPerOrder).optional(),
        /** Each ticket's answers, in the order of `attendees`; a ticket left out has none. */
        answers: z.array(ticketAnswers).optional(),
        ticketTypeId: z.string(),
        /**
         * The Sessions the Buyer chose for each ticket, none for an empty list. Left out, its tickets
         * get their automatic ones. The Order is refused if one has another day or time by now.
         */
        sessions: z.array(z.array(seenSession)).optional(),
        /** What the Buyer saw it admit to. The Order is refused if it no longer does. */
        admits: seenAdmission,
        quantity: z.int().positive().max(maxTicketsPerOrder),
      })
      .refine(({ answers = [], quantity }) => answers.length <= quantity)
      .refine(({ sessions, quantity }) => !sessions || sessions.length === quantity),
  )
  .min(1)
  .max(maxTicketsPerOrder)
  .refine(
    (tickets) =>
      tickets.reduce((total, ticket) => total + ticket.quantity, 0) <= maxTicketsPerOrder,
  )
  .refine(
    (tickets) => new Set(tickets.map((ticket) => ticket.ticketTypeId)).size === tickets.length,
  )

export type OrderTickets = z.infer<typeof orderTickets>

export type TicketAttendee = z.infer<typeof ticketAttendee>

export type AttendeeIssue = {
  ok: false
  reason: 'ATTENDEE_REQUIRED' | 'GUEST_EMAIL_LIMIT'
  ticket: number
}

/** Ticket numbers follow the checkout form across Ticket Types. */
export function attendeeIssue(
  tickets: Pick<OrderTickets[number], 'quantity' | 'attendees'>[],
): AttendeeIssue | undefined {
  let ticket = 0
  for (const { quantity, attendees = [] } of tickets) {
    if (attendees.length !== quantity)
      return {
        ok: false,
        reason: 'ATTENDEE_REQUIRED',
        ticket: ticket + Math.min(quantity, attendees.length) + 1,
      }
    ticket += quantity
  }
  return undefined
}

export function quantityLimit({
  capacity,
  registeredCount,
}: {
  capacity: number | null
  registeredCount: number
}) {
  return capacity === null
    ? maxTicketsPerOrder
    : Math.min(maxTicketsPerOrder, capacity - registeredCount)
}
