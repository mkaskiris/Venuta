import type { EventDates } from './agenda.ts'
import { lastAdmission } from './ticket-days.ts'

/** `days` are those a ticket of it admits to, null for the whole Event. */
type SalePeriod = { salesStartAt: Date | null; salesEndAt: Date | null; days: number[] | null }

type SaleState = { state: 'on_sale' | 'ended' } | { state: 'scheduled'; startsAt: Date }

/** What a visitor can do about a Ticket Type, or about all of an Event's together. */
export type TicketSales = SaleState | { state: 'sold_out' }

/**
 * Whether a Ticket Type is on sale at `now`: from its start of sales until, not including, its end,
 * its last day's or its Event's, whichever is first. Says nothing about places left or the Event's status.
 */
export function saleState(
  { salesStartAt, salesEndAt, days }: SalePeriod,
  event: EventDates,
  now: Date,
): SaleState {
  const lastEntry = lastAdmission(days, event)
  if (!lastEntry || lastEntry <= now || (salesEndAt && salesEndAt <= now)) return { state: 'ended' }
  if (salesStartAt && salesStartAt > now) {
    // An Event moved earlier can end before its sales would start.
    return salesStartAt < lastEntry
      ? { state: 'scheduled', startsAt: salesStartAt }
      : { state: 'ended' }
  }
  return { state: 'on_sale' }
}

/** `saleState`, or sold out when it can't be bought now or later because no places are left. */
export function ticketSales(
  period: SalePeriod,
  event: EventDates,
  hasRoom: boolean,
  now: Date,
): TicketSales {
  const sales = saleState(period, event, now)
  return hasRoom || sales.state === 'ended' ? sales : { state: 'sold_out' }
}

/** What the Event offers when its Ticket Types offer `types`: the soonest any can be bought, if any can. */
export function eventSales(types: TicketSales[]): TicketSales {
  if (types.some(({ state }) => state === 'on_sale')) return { state: 'on_sale' }
  const [next] = types
    .flatMap((sales) => (sales.state === 'scheduled' ? [sales] : []))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
  if (next) return next
  return { state: types.every(({ state }) => state === 'ended') ? 'ended' : 'sold_out' }
}

export type SalesIssue =
  | { ok: false; reason: 'TICKET_SALES_ENDED'; ticketType: string }
  | {
      ok: false
      reason: 'TICKET_SALES_NOT_STARTED'
      ticketType: string
      startsAt: Date
      timeZone: string
    }

/** Why an Order of `types` is refused at `now`, for the first that isn't on sale. */
export function salesIssue(
  types: (SalePeriod & { name: string })[],
  event: EventDates,
  now: Date,
): SalesIssue | undefined {
  for (const { name: ticketType, ...period } of types) {
    const sales = saleState(period, event, now)
    if (sales.state === 'ended') return { ok: false, reason: 'TICKET_SALES_ENDED', ticketType }
    if (sales.state === 'scheduled') {
      const { startsAt } = sales
      const { timeZone } = event
      return { ok: false, reason: 'TICKET_SALES_NOT_STARTED', ticketType, startsAt, timeZone }
    }
  }
  return undefined
}
