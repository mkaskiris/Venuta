import type { Admission } from './admission.ts'
import type { EventDates } from './agenda.ts'
import { refusalToTake, type SessionToChoose } from './session-choice.ts'
import { lastAdmission } from './ticket-days.ts'

type SalePeriod = { salesStartAt: Date | null; salesEndAt: Date | null; admits: Admission }

type SaleState = { state: 'on_sale' | 'ended' } | { state: 'scheduled'; startsAt: Date }

/** What a visitor can do about a Ticket Type, or about all of an Event's together. */
export type TicketSales =
  | SaleState
  | { state: 'sold_out' }
  /** Its Buyer picks Sessions, and can't see any. */
  | { state: 'agenda_hidden' }
  /** Fewer Sessions than its number can still be picked. */
  | { state: 'too_few_sessions' }

/**
 * Whether a Ticket Type is on sale at `now`: from its start of sales until, not including, its end,
 * its last day's or its Event's, whichever is first. Says nothing about places left or the Event's status.
 */
export function saleState(
  { salesStartAt, salesEndAt, admits }: SalePeriod,
  event: EventDates,
  now: Date,
): SaleState {
  const lastEntry = lastAdmission(admits, event)
  if (!lastEntry || lastEntry <= now || (salesEndAt && salesEndAt <= now)) return { state: 'ended' }
  if (salesStartAt && salesStartAt > now) {
    // An Event moved earlier can end before its sales would start.
    return salesStartAt < lastEntry
      ? { state: 'scheduled', startsAt: salesStartAt }
      : { state: 'ended' }
  }
  return { state: 'on_sale' }
}

/**
 * `saleState`, or what else keeps the Ticket Type from being bought: no places left or, when its
 * Buyer picks from the Event's `sessions`, too few of those.
 */
export function ticketSales(
  type: SalePeriod & { hasRoom: boolean },
  event: EventDates & { agendaPublishedAt: Date | null },
  sessions: SessionToChoose[],
  now: Date,
): TicketSales {
  const { admits, hasRoom } = type
  const sales = saleState(type, event, now)
  if (sales.state === 'ended') return sales
  if (!hasRoom) return { state: 'sold_out' }
  if (sales.state === 'scheduled' || admits.kind !== 'sessions') return sales
  if (event.agendaPublishedAt === null) return { state: 'agenda_hidden' }
  const free = sessions.filter((session) => refusalToTake(admits, session, event, now) === null)
  return free.length < admits.count ? { state: 'too_few_sessions' } : sales
}

/** What the Event offers when its Ticket Types offer `types`: the soonest any can be bought, if any can. */
export function eventSales(types: TicketSales[]): TicketSales {
  if (types.some(({ state }) => state === 'on_sale')) return { state: 'on_sale' }
  const [next] = types
    .flatMap((sales) => (sales.state === 'scheduled' ? [sales] : []))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
  if (next) return next
  // The first says best what can still change.
  const reasons = ['agenda_hidden', 'sold_out', 'too_few_sessions'] as const
  return { state: reasons.find((reason) => types.some(({ state }) => state === reason)) ?? 'ended' }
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
