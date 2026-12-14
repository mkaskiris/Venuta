import { z } from 'zod'

export const maxTicketsPerOrder = 10

export const orderTickets = z
  .array(
    z.object({
      ticketTypeId: z.string(),
      quantity: z.int().positive().max(maxTicketsPerOrder),
    }),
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
