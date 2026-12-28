import { Link } from '@tanstack/react-router'
import { canManageEvents } from '#/auth/roles'
import { Button } from '#/components/ui/button'
import { CapacityBar } from '#/components/ui/capacity-bar'
import { Card, CardAction, CardContent, CardHeader, CardRow, CardRows } from '#/components/ui/card'
import { Headline } from '#/components/ui/headline'
import { Popover, PopoverContent, PopoverTrigger } from '#/components/ui/popover'
import { StatusText } from '#/components/ui/status-text'
import type { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { TicketSwatch } from './ticket'
import { formatLongDate } from './wall-clock'

type Org = Awaited<ReturnType<typeof client.org.list>>[number]
type UpcomingEvent = Awaited<ReturnType<typeof client.event.upcomingOfOrgs>>[number]

/** What is coming up in all the Person's `orgs`, and the way to each Org. */
export function EventsYouRun({
  as,
  orgs,
  events,
}: {
  as: 'h1' | 'h2'
  orgs: Org[]
  /** Undefined until they load. */
  events: UpcomingEvent[] | undefined
}) {
  return (
    <section aria-labelledby="events-you-run">
      <Card>
        <CardHeader>
          <Headline as={as} size="card" id="events-you-run">
            {m.home_events_title()}
          </Headline>
          <CardAction className="-mr-4">
            <NewEvent orgs={orgs.filter(({ role }) => canManageEvents(role))} />
          </CardAction>
        </CardHeader>
        {events?.length ? (
          <CardRows>
            {events.map((event) => (
              <li key={event.slug}>
                <EventRow event={event} />
              </li>
            ))}
          </CardRows>
        ) : null}
        <CardContent className="grid gap-4 text-sm">
          {events?.length === 0 ? (
            <p className="text-muted-foreground">{m.home_events_empty()}</p>
          ) : null}
          <nav
            aria-label={m.org_switcher_label()}
            className="flex flex-wrap items-baseline gap-x-4 gap-y-2"
          >
            <span aria-hidden="true" className="text-muted-foreground">
              {m.org_switcher_label()}
            </span>
            {orgs.map(({ slug, name }) => (
              <Link
                key={slug}
                to="/orgs/$orgSlug"
                params={{ orgSlug: slug }}
                className="min-w-0 font-semibold"
              >
                {name}
              </Link>
            ))}
          </nav>
        </CardContent>
      </Card>
    </section>
  )
}

function EventRow({ event }: { event: UpcomingEvent }) {
  const { title, startsAt, timeZone, status, slug, look, org } = event
  const { registeredCount: taken, capacity } = event
  const isDraft = status === 'draft'
  return (
    <CardRow asChild>
      <Link to="/orgs/$orgSlug/events/$slug" params={{ orgSlug: org.slug, slug }}>
        <TicketSwatch look={look} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{title}</p>
          <p className="text-sm text-muted-foreground">
            <time dateTime={startsAt.toISOString()}>{formatLongDate(startsAt, timeZone)}</time> ·{' '}
            {org.name}
          </p>
          {isDraft || capacity === null ? null : (
            <div className="mt-2">
              <CapacityBar taken={taken} capacity={capacity} />
            </div>
          )}
        </div>
        {isDraft ? (
          <StatusText variant="draft" />
        ) : (
          <span className="shrink-0 text-sm">
            <span aria-hidden="true">
              {capacity === null ? taken : m.home_events_taken_of({ taken, capacity })}
            </span>
            <span className="sr-only">
              {capacity === null
                ? m.ticket_types_taken({ taken })
                : m.ticket_types_taken_of({ taken, capacity })}
            </span>
          </span>
        )}
      </Link>
    </CardRow>
  )
}

/** Starts an Event in the one Org of `orgs`, or in the one picked from several. */
function NewEvent({ orgs }: { orgs: Org[] }) {
  const [first, ...others] = orgs
  if (!first) return null
  if (!others.length) {
    return (
      <Button asChild variant="link">
        <Link to="/orgs/$orgSlug/events/new" params={{ orgSlug: first.slug }}>
          {m.events_new_link()}
        </Link>
      </Button>
    )
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="link">{m.events_new_link()}</Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={m.home_new_event_in()}>
        <div className="max-h-(--radix-popover-content-available-height) w-64 overflow-y-auto p-2 text-sm">
          <p className="px-2 py-1.5 text-muted-foreground">{m.home_new_event_in()}</p>
          <ul>
            {orgs.map(({ slug, name }) => (
              <li key={slug}>
                <Link
                  to="/orgs/$orgSlug/events/new"
                  params={{ orgSlug: slug }}
                  className="flex min-h-11 items-center rounded-md px-2 font-semibold wrap-anywhere no-underline hover:bg-accent hover:text-accent-foreground focus-visible:-outline-offset-2"
                >
                  {name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </PopoverContent>
    </Popover>
  )
}
