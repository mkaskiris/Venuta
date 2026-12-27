import { z } from 'zod'
import { ticketAnswers } from './answer-input.ts'

export const maxTicketsPerOrder = 10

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
        quantity: z.int().positive().max(maxTicketsPerOrder),
      })
      .refine(({ answers = [], quantity }) => answers.length <= quantity),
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
  reason: 'ATTENDEE_REQUIRED' | 'ATTENDEE_DUPLICATE' | 'GUEST_EMAIL_LIMIT'
  ticket: number
}

/** Ticket numbers follow the checkout form across Ticket Types. */
export function attendeeIssue(
  tickets: OrderTickets,
  taken: readonly string[],
): AttendeeIssue | undefined {
  const emails = new Set(taken)
  let ticket = 0
  for (const { quantity, attendees = [] } of tickets) {
    if (attendees.length !== quantity)
      return {
        ok: false,
        reason: 'ATTENDEE_REQUIRED',
        ticket: ticket + Math.min(quantity, attendees.length) + 1,
      }
    for (const { email } of attendees) {
      ticket++
      if (emails.has(email)) return { ok: false, reason: 'ATTENDEE_DUPLICATE', ticket }
      emails.add(email)
    }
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
