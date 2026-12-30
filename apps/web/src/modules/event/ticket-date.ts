import { type Admission, datedAdmission, sessionDate, ticketDates } from '@venuta/core/rules'
import { formatDay } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

type EventDates = Parameters<typeof ticketDates>[1]

/** The date on a ticket. Its large text is two `lines`: "13" and "Mar", "12–14" and "Mar", or "30 Mar –" and "2 Apr". */
export function ticketDate(admits: Admission, event: EventDates) {
  const { first, last } = ticketDates(admits, event)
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
    fromStart: admits.kind !== 'sessions' && first === sessionDate(event, 1),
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

/** The dates a Person's ticket is for: its days, or those of the Sessions on it. Null when it has none of its own. */
export function ownDates(
  { admits, sessions }: { admits: Admission; sessions: { day: number }[] },
  event: EventDates,
) {
  if (admits.kind === 'days') return admissionText(admits, event)
  if (admits.kind === 'event' || !sessions.length) return null
  return dateList([...new Set(sessions.map(({ day }) => sessionDate(event, day)))])
}
