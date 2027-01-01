import type { Event } from '@venuta/core'
import type { Admission } from '@venuta/core/rules'
import { EmailLink, EmailRow, EmailRowDetail } from '#/lib/email.server'
import { cityOf, offsetAt } from '#/lib/time-zones'
import { addressLine, directionsUrl } from '#/modules/event/directions'
import { ownDates, ticketDate } from '#/modules/event/ticket-date'
import { clockOf, formatFullDay, toWallClock } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

type Times = Pick<Event, 'startsAt' | 'endsAt' | 'timeZone'>

function dayAndTime(instant: Date, timeZone: string) {
  return m.event_email_day_time({
    day: formatFullDay(instant, timeZone),
    time: clockOf(instant, timeZone),
  })
}

/** "Friday 7 May 2027, 19:00", in the Event's zone. */
export function startOf({ startsAt, timeZone }: Times) {
  return dayAndTime(startsAt, timeZone)
}

/** The large "7 May" or "7–9 May" on a ticket, and the small "Fri · 19:00" or, for several days, "19:00". */
export function ticketDay(admits: Admission, event: Times) {
  const { span, lines, weekday, fromStart } = ticketDate(admits, event)
  const time = fromStart ? clockOf(event.startsAt, event.timeZone) : null
  return {
    span,
    lines,
    day: lines.join(' '),
    start: time === null ? weekday : span === 'day' ? `${weekday} · ${time}` : time,
  }
}

/** The start and end; the end's day only when it is another one. */
export function rangeOf({ startsAt, endsAt, timeZone }: Times) {
  const sameDay = formatFullDay(startsAt, timeZone) === formatFullDay(endsAt, timeZone)
  return m.event_email_time_range({
    starts: dayAndTime(startsAt, timeZone),
    ends: sameDay ? clockOf(endsAt, timeZone) : dayAndTime(endsAt, timeZone),
  })
}

/** "Athens time (GMT+3)", or "(GMT+2, then GMT+3)" when the clocks change before the end. */
function zoneOf({ startsAt, endsAt, timeZone }: Times) {
  const first = offsetAt(timeZone, toWallClock(startsAt, timeZone))
  const last = offsetAt(timeZone, toWallClock(endsAt, timeZone))
  const city = cityOf(timeZone)
  return first === last
    ? m.event_email_zone({ city, offset: first })
    : m.event_email_zone_changing({ city, first, last })
}

/** `rangeOf` and the zone it is in. */
export function rangeInZone(times: Times) {
  return `${rangeOf(times)}, ${zoneOf(times)}`
}

/** When an Event is and, once moved, when it was `before`. */
export function WhenRow({ times, before }: { times: Times; before?: Times }) {
  return (
    <EmailRow label={m.event_email_when()}>
      {rangeOf(times)}
      <EmailRowDetail>{zoneOf(times)}</EmailRowDetail>
      {before ? (
        <EmailRowDetail was>
          {m.event_email_was({
            before: before.timeZone === times.timeZone ? rangeOf(before) : rangeInZone(before),
          })}
        </EmailRowDetail>
      ) : null}
    </EmailRow>
  )
}

/** When a ticket is for: its own dates and then the Event's, or only the Event's when it has none. */
export function TicketWhenRow({
  ticket,
  event,
}: {
  ticket: Parameters<typeof ownDates>[0]
  event: Times
}) {
  const own = ownDates(ticket, event)
  if (own === null) return <WhenRow times={event} />
  return (
    <EmailRow label={m.event_email_when()}>
      {own}
      <EmailRowDetail>{m.order_email_event_times({ times: rangeInZone(event) })}</EmailRowDetail>
    </EmailRow>
  )
}

/**
 * Where an Event is and, once moved, where it was `before`. An online one shows its join link,
 * unless `hideJoinLink`.
 */
export function WhereRow({
  location,
  hideJoinLink = false,
  before,
}: {
  location: Event['location']
  hideJoinLink?: boolean
  before?: Event['location']
}) {
  return (
    <EmailRow label={m.event_email_where()}>
      {location.kind === 'online' ? (
        <>
          {m.event_email_online()}
          {hideJoinLink ? null : (
            <EmailRowDetail>
              <EmailLink href={location.url}>{location.url}</EmailLink>
            </EmailRowDetail>
          )}
        </>
      ) : (
        <>
          {location.venueName}
          <EmailRowDetail>
            {addressLine(location.address)} ·{' '}
            <EmailLink href={directionsUrl(location.venueName, location.address)}>
              {m.event_email_directions()}
            </EmailLink>
          </EmailRowDetail>
        </>
      )}
      {before ? (
        <EmailRowDetail was>
          {m.event_email_was({
            before:
              hideJoinLink && before.kind === 'online' ? m.event_email_online() : placeOf(before),
          })}
        </EmailRowDetail>
      ) : null}
    </EmailRow>
  )
}

export function placeOf(location: Event['location']) {
  return location.kind === 'online'
    ? `${m.event_email_online()}, ${location.url}`
    : `${location.venueName}, ${addressLine(location.address)}`
}
