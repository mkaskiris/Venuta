import {
  type Admission,
  type DatedTicket,
  datedAdmission,
  nextDate,
  ownDates,
  sessionDate,
  ticketDates,
} from '@venuta/core/rules'
import { daysUntil, formatDay, toInstant } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

type EventDates = Parameters<typeof ticketDates>[1]

/** The date on a ticket. Its large text is two `lines`: "13" and "Mar", "12–14" and "Mar", or "30 Mar –" and "2 Apr". */
export function ticketDate(ticket: DatedTicket, event: EventDates) {
  const { first, last } = ticketDates(ticket, event)
  const part = (date: string, options: Intl.DateTimeFormatOptions) =>
    new Date(`${date}T00:00Z`).toLocaleString(getLocale(), { ...options, timeZone: 'UTC' })
  const between = (options: Intl.DateTimeFormatOptions) =>
    first === last ? part(first, options) : `${part(first, options)}–${part(last, options)}`
  const oneMonth = first.slice(0, 7) === last.slice(0, 7)
  const dayAndMonth = (date: string) =>
    `${part(date, { day: 'numeric' })} ${part(date, { month: 'short' })}`
  return {
    span: first === last ? 'day' : oneMonth ? 'days' : 'months',
    lines: oneMonth
      ? [between({ day: 'numeric' }), part(first, { month: 'short' })]
      : [`${dayAndMonth(first)} –`, dayAndMonth(last)],
    weekday: between({ weekday: 'short' }),
    year: part(first, { year: 'numeric' }),
    /** Only then is the Event's start time also this ticket's. */
    fromStart: ticket.admits.kind !== 'sessions' && first === sessionDate(event, 1),
  } as const
}

/** "Sat 13 Mar and Sun 14 Mar". */
export function dateList(dates: string[]) {
  return new Intl.ListFormat(getLocale()).format(dates.map((date) => formatDay(date, 'short')))
}

/** What a ticket admits to, in words: "Sat 13 Mar and Sun 14 Mar", "3 Sessions", or null for the whole Event. */
export function admissionText(admits: Admission, event: EventDates) {
  const dated = datedAdmission(admits, event)
  switch (dated.kind) {
    case 'event':
      return null
    case 'days':
      return dateList(dated.days)
    case 'sessions':
      return m.sessions_count({ count: dated.count })
  }
}

/** The dates a ticket is for, in words. Null when it has none of its own. */
export function ownDatesText(ticket: DatedTicket, event: EventDates) {
  const dates = ownDates(ticket, event)
  return dates && dateList(dates)
}

/**
 * How long until the next date `ticket` is for, such as "Tomorrow" or "In 28 days", in the page's
 * locale. Null once its last one is over.
 */
export function countdown(ticket: DatedTicket, event: EventDates, now = new Date()) {
  const { startsAt, timeZone } = event
  const first = sessionDate(event, 1)
  const dates = ownDates(ticket, event)
  const next = dates ? nextDate(dates, timeZone, now) : first
  if (next === undefined) return null
  // Only the Event's first day has a start time.
  if (next === first && startsAt <= now) return m.my_tickets_now()
  // Past midnight, a day that isn't over began yesterday.
  const days = Math.max(0, daysUntil(toInstant(`${next}T00:00`, timeZone), timeZone, now))
  const text = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' }).format(days, 'day')
  return text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1)
}
