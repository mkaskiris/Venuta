import { eventInput, ticketTypeInput } from '@venuta/core/rules'
import { z } from 'zod'
import { wallClock } from '#/modules/event/event-input'
import { toInstant } from '#/modules/event/wall-clock'

/**
 * A Ticket Type as the form sends it: its start and end of sales as wall-clock times in `timeZone`,
 * the one the form named, so that they mean what the person saw even if the Event's has changed since.
 */
export const ticketTypeFormInput = z
  .object({
    ...ticketTypeInput.shape,
    salesStartAt: wallClock.nullable(),
    salesEndAt: wallClock.nullable(),
    timeZone: eventInput.shape.timeZone,
  })
  .transform(
    // Annotated because pipe needs the output to fit ticketTypeInput's input.
    ({ timeZone, salesStartAt, salesEndAt, ...rest }): z.input<typeof ticketTypeInput> => ({
      ...rest,
      salesStartAt: salesStartAt === null ? null : toInstant(salesStartAt, timeZone),
      salesEndAt: salesEndAt === null ? null : toInstant(salesEndAt, timeZone),
    }),
  )
  .pipe(ticketTypeInput)

export type TicketTypeFormInput = z.input<typeof ticketTypeFormInput>
