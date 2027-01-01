import { Link } from '@tanstack/react-router'
import type { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { CoverImage } from './cover-image'
import { Ticket } from './ticket'
import { ownDatesText } from './ticket-date'
import { formatInZone, hasPassed } from './wall-clock'

type Items = PersonalEvent[]

export type PersonalEvent = Awaited<ReturnType<typeof client.event.listPersonal>>['items'][number]

/** Whether a ticket for it can still be used or paid for. */
export const isLive = ({ status, endsAt }: PersonalEvent) =>
  status !== 'cancelled' && status !== 'ticket_cancelled' && !hasPassed(endsAt)

/** The pill above the front ticket's title. */
export const badge = 'rounded-full px-2.5 py-0.5 text-xs font-semibold'

const labels = {
  pending: m.registration_payment_pending,
  others: m.my_tickets_others,
  cancelled: m.events_status_cancelled,
  ticket_cancelled: m.registration_ticket_cancelled,
}

function stampOf({ status }: PersonalEvent) {
  if (status === 'pending') return m.my_tickets_unpaid()
  return status === 'cancelled' || status === 'ticket_cancelled' ? m.my_tickets_cancelled() : null
}

/** When the ticket is for, in words: its own dates, or the start of the Event. */
export const ticketWhen = (item: PersonalEvent) =>
  ownDatesText(item, item) ?? formatInZone(item.startsAt, item.timeZone)

export const ticketLabel = (item: PersonalEvent) => `${item.title}, ${ticketWhen(item)}`

/** The Event's ticket to show in front, stamped when it can't be used. */
export function PersonalTicket({ item }: { item: PersonalEvent }) {
  // Its places went with it, and its open ones aren't there to choose.
  const lost = item.status === 'cancelled' || item.status === 'ticket_cancelled'
  return (
    <Ticket
      look={item.look}
      orgName={item.orgName}
      ticketType={item.ticketType}
      admits={item.admits}
      sessions={item.sessions}
      slotsShown={item.agendaShown && !lost}
      startsAt={item.startsAt}
      endsAt={item.endsAt}
      timeZone={item.timeZone}
      bannerUrl={item.bannerUrl}
      stamp={stampOf(item)}
    />
  )
}

/** Events without a ticket to show, as a plain list. Each one opens its tickets on the `tab`. */
export function PersonalEvents({ items, tab }: { items: Items; tab?: 'past' }) {
  return (
    <ul className="w-full divide-y">
      {items.map((event) => (
        <li key={event.shortCode} className="flex gap-4 py-3 wrap-anywhere">
          <div className="w-24 shrink-0 sm:w-36">
            <CoverImage src={event.coverUrl} />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <Link
                className="font-semibold"
                to="/my-tickets"
                search={{ ...(tab ? { tab } : {}), event: event.slug }}
                resetScroll={!tab}
              >
                {event.title}
              </Link>
              {event.status !== 'attending' ? (
                <span className="text-sm font-medium">{labels[event.status]()}</span>
              ) : null}
            </div>
            <p className="text-sm text-muted-foreground">
              {formatInZone(event.startsAt, event.timeZone)}
            </p>
            <p className="text-sm whitespace-pre-line">
              {event.venueName
                ? [event.venueName, event.venueAddress].join(', ')
                : m.events_location_online()}
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}
