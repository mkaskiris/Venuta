import { Link } from '@tanstack/react-router'
import type { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { CoverImage } from './event-cover'
import { formatInZone } from './wall-clock'

type Items = Awaited<ReturnType<typeof client.event.listPersonal>>['items']

const labels = {
  pending: m.registration_payment_pending,
  others: m.your_events_others,
  cancelled: m.events_status_cancelled,
  ticket_cancelled: m.registration_ticket_cancelled,
  checked_in: m.attendees_attendance_checked_in,
}

export function PersonalEvents({ items }: { items: Items }) {
  return (
    <ul className="divide-y">
      {items.map((event) => (
        <li key={event.shortCode} className="flex gap-4 py-3 wrap-anywhere">
          <div className="w-24 shrink-0 sm:w-36">
            <CoverImage src={event.coverUrl} />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <Link
                className="font-semibold"
                to={event.status === 'pending' ? '/events/$slug' : '/your-events/$slug'}
                params={{ slug: event.slug }}
                preload={false}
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
