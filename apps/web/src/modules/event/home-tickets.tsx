import { Link } from '@tanstack/react-router'
import { Button } from '#/components/ui/button'
import { Card, CardAction, CardHeader, CardRow, CardRows } from '#/components/ui/card'
import { Headline } from '#/components/ui/headline'
import { StatusText } from '#/components/ui/status-text'
import { m } from '#/paraglide/messages'
import { type PersonalEvent, PersonalTicket } from './personal-events'
import { TicketSwatch } from './ticket'
import { type Stack, StackDots, TicketStack } from './ticket-stack'
import { countdown, formatInZone, formatLongDate } from './wall-clock'

export type HomeStack = Stack<PersonalEvent & { id: string }>

/** The ticket in front of the stack, large, with the ways to its QR code and its Event's page. */
export function FrontTicket({ stack }: { stack: HomeStack }) {
  const { chosen: front } = stack
  if (!front) return null
  const { status, slug, startsAt, timeZone, venueName, venueAddress } = front
  return (
    <section
      aria-labelledby="front-ticket"
      className="grid items-center gap-x-16 gap-y-7 pt-6 sm:grid-cols-[17rem_minmax(0,1fr)]"
    >
      <div className="mx-auto grid w-52 gap-6 sm:w-full">
        <TicketStack
          stack={stack}
          label={m.my_tickets_title()}
          nameOf={(item) => `${item.title}, ${formatInZone(item.startsAt, item.timeZone)}`}
          face={(item) => <PersonalTicket item={item} />}
        />
        <StackDots stack={stack} />
      </div>
      <div className="grid justify-items-start gap-4">
        <div className="flex flex-wrap gap-2">
          <span className={`${badge} bg-accent text-accent-foreground`}>
            {countdown(startsAt, timeZone)}
          </span>
          {status === 'pending' ? <StatusText variant="paymentPending" /> : null}
          {status === 'others' ? (
            <span className={`${badge} bg-secondary text-secondary-foreground`}>
              {m.my_tickets_others()}
            </span>
          ) : null}
        </div>
        <Headline id="front-ticket">{front.title}</Headline>
        <div className="text-lg text-muted-foreground">
          <p>{formatInZone(startsAt, timeZone)}</p>
          <p className="whitespace-pre-line">
            {venueName === null ? m.events_location_online() : [venueName, venueAddress].join(', ')}
          </p>
        </div>
        <div className="mt-2 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/my-tickets" search={{ event: slug }} preload={false}>
              {/* Only an own ticket to an in-person Event always has a code there. */}
              {status === 'attending' && venueName !== null
                ? m.my_tickets_show_code()
                : m.events_public_see_tickets()}
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link to="/events/$slug" params={{ slug }}>
              {m.home_event_page()}
            </Link>
          </Button>
        </div>
      </div>
    </section>
  )
}

const badge = 'rounded-full px-2.5 py-0.5 text-xs font-semibold'

const shownTickets = 5

/** The soonest of the Person's `items`, each opening its tickets, and the way to them all. */
export function MoreTickets({
  as,
  title,
  items,
}: {
  as: 'h1' | 'h2'
  title: string
  items: PersonalEvent[]
}) {
  return (
    <section aria-labelledby="more-tickets">
      <Card>
        <CardHeader>
          <Headline as={as} size="card" id="more-tickets">
            {title}
          </Headline>
          <CardAction className="-mr-4">
            <Button asChild variant="link">
              <Link to="/my-tickets" preload={false}>
                {m.home_see_all()}
              </Link>
            </Button>
          </CardAction>
        </CardHeader>
        <CardRows>
          {items.slice(0, shownTickets).map((item) => (
            <li key={item.shortCode}>
              <CardRow asChild>
                <Link to="/my-tickets" search={{ event: item.slug }} preload={false}>
                  <TicketSwatch look={item.look} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{item.title}</p>
                    <p className="text-sm text-muted-foreground">
                      {formatLongDate(item.startsAt, item.timeZone)}
                    </p>
                  </div>
                  {item.status === 'pending' ? <StatusText variant="paymentPending" /> : null}
                </Link>
              </CardRow>
            </li>
          ))}
        </CardRows>
      </Card>
    </section>
  )
}
