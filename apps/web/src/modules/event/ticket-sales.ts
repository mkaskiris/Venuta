import type { TicketSales } from '@venuta/core/rules'
import { clockOf, dateAndTime, formatDay, toWallClock } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

/** The day and clock time sales start at, in `timeZone`: "Friday 5 March" and "10:00". */
function startOf(startsAt: Date, timeZone: string, width: 'long' | 'short' = 'long') {
  const [date] = dateAndTime(toWallClock(startsAt, timeZone))
  return { day: formatDay(date, width), time: clockOf(startsAt, timeZone) }
}

/** Why nothing can be bought, or null while it can. */
export function salesText(sales: TicketSales, timeZone: string) {
  switch (sales.state) {
    case 'on_sale':
      return null
    case 'sold_out':
      return m.registration_sold_out()
    case 'ended':
      return m.registration_sales_ended()
    case 'scheduled':
      return m.registration_on_sale_from(startOf(sales.startsAt, timeZone))
    case 'agenda_hidden':
      return m.registration_agenda_to_come()
    case 'too_few_sessions':
      return m.registration_too_few_sessions()
  }
}

/** `salesText`, short enough to stamp on a ticket. */
export function salesStamp(sales: TicketSales, timeZone: string) {
  if (sales.state === 'scheduled')
    return m.registration_on_sale_stamp({ day: startOf(sales.startsAt, timeZone, 'short').day })
  if (sales.state === 'agenda_hidden') return m.registration_agenda_to_come_stamp()
  return salesText(sales, timeZone)
}

export function salesNotStartedText({
  ticketType,
  startsAt,
  timeZone,
}: {
  ticketType: string
  startsAt: Date
  timeZone: string
}) {
  return m.registration_sales_not_started({ ticketType, ...startOf(startsAt, timeZone) })
}
