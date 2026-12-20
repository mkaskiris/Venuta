import { Link } from '@tanstack/react-router'
import type { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { formatInZone } from './wall-clock'

type Items = Awaited<ReturnType<typeof client.event.listPersonal>>['items']

export function PersonalEvents({ items }: { items: Items }) {
  return (
    <ul className="divide-y">
      {items.map((event) => (
        <li key={event.shortCode} className="space-y-1 py-3 wrap-anywhere">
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
              <span className="text-sm font-medium">
                {event.status === 'pending'
                  ? m.registration_payment_pending()
                  : m.your_events_others()}
              </span>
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
        </li>
      ))}
    </ul>
  )
}
