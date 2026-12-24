/** The looks a Ticket Type's ticket can have, in the order Venuta gives them out. */
export const ticketLooks = ['aurora', 'gold', 'frost', 'ember', 'violet'] as const

export type TicketLook = (typeof ticketLooks)[number]

/** The look for a new Ticket Type at an Event whose others have `taken`: the least used, first in order on a tie. */
export function nextTicketLook(taken: readonly TicketLook[]): TicketLook {
  const uses = (look: TicketLook) => taken.filter((each) => each === look).length
  return ticketLooks.reduce((least, look) => (uses(look) < uses(least) ? look : least))
}
