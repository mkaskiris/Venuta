import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { StatusText } from '#/components/ui/status-text'
import { paymentLabel } from '#/modules/event/attendee-status'
import { directionsUrl } from '#/modules/event/directions'
import type { TicketsPage } from '#/modules/event/event-tickets'
import { badge, isLive, type PersonalEvent } from '#/modules/event/personal-events'
import { priceLabel } from '#/modules/event/price'
import { countdown, ownDatesText } from '#/modules/event/ticket-date'
import { formatInZone, hasPassed } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

/**
 * What the holder needs to know about the Event in front: when, where, `children` for its tickets,
 * their Orders and whom to ask. What the list already knows shows before `details` load.
 */
export function MyTicketDetails({
  front,
  heading,
  details,
  failed,
  returning,
  turnButton,
  children,
}: {
  front: PersonalEvent
  heading: ReactNode
  details: TicketsPage | undefined
  failed: boolean
  /** Whether Stripe just sent the Buyer back after paying. */
  returning: boolean
  turnButton: ReactNode
  children: ReactNode
}) {
  const { startsAt, endsAt, timeZone } = front
  const ended = hasPassed(endsAt)
  const until = ended ? null : countdown(front, front)
  const own = ownDatesText(front, front)
  const starts = formatInZone(startsAt, timeZone)
  const ends = formatInZone(endsAt, timeZone)
  const active = details?.tickets.filter((ticket) => !ticket.cancelled) ?? []
  const [only] = active
  const type = active.length === 1 && only ? only.ticketType : front.ticketType
  const usable = isLive(front)
  const unpaid = details?.checkout?.status === 'pending'
  return (
    <>
      <div className="grid justify-items-start gap-3">
        <div className="flex flex-wrap gap-2">
          {front.status === 'cancelled' ? (
            <StatusText variant="cancelled" />
          ) : until ? (
            <span className={`${badge} bg-accent text-accent-foreground`}>{until}</span>
          ) : null}
          {front.status === 'pending' ? <StatusText variant="paymentPending" /> : null}
          <span className={`${badge} bg-secondary text-secondary-foreground`}>
            {active.length > 1 ? m.registration_count({ count: active.length }) : type}
          </span>
        </div>
        {heading}
        {unpaid ? (
          // Only Stripe's return after paying names the Order; on any other visit it may be unpaid.
          <output className="block">
            {returning ? m.registration_confirming() : m.registration_payment_unfinished()}
          </output>
        ) : null}
        {unpaid && !returning ? (
          <Button asChild size="lg">
            <Link to="/events/$slug" params={{ slug: front.slug }}>
              {m.my_tickets_finish_paying()}
            </Link>
          </Button>
        ) : null}
        <div className="flex flex-wrap gap-2 empty:hidden">
          {turnButton}
          {details?.event.onSale && !unpaid ? (
            <Button asChild variant="outline" size="lg">
              <Link to="/events/$slug" params={{ slug: front.slug }}>
                {m.my_tickets_add_tickets()}
              </Link>
            </Button>
          ) : null}
          {usable && front.venueName !== null ? (
            <Button asChild variant="outline" size="lg">
              <a
                href={directionsUrl(front.venueName, front.venueAddress ?? '')}
                target="_blank"
                rel="noreferrer"
              >
                {m.my_tickets_directions()}
              </a>
            </Button>
          ) : null}
          {usable && front.status === 'attending' ? (
            <Button asChild variant="outline" size="lg">
              <a href={`/api/my-tickets/${front.shortCode}/calendar`} download>
                {m.my_tickets_add_to_calendar()}
              </a>
            </Button>
          ) : null}
        </div>
      </div>
      <dl className={facts}>
        <Fact label={m.events_public_when()}>
          <span className="block font-semibold">{own ?? starts}</span>
          <span className="block">
            {own
              ? m.order_email_event_times({ times: m.event_email_time_range({ starts, ends }) })
              : m.events_public_until({ time: ends })}
          </span>
        </Fact>
        <Fact label={m.events_public_where()}>
          <span className="block font-semibold">
            {front.venueName ?? m.events_location_online()}
          </span>
          {front.venueName === null ? (
            details?.joinLink ? (
              <a href={details.joinLink} target="_blank" rel="noreferrer">
                {details.joinLink}
              </a>
            ) : null
          ) : (
            <span className="block whitespace-pre-line">{front.venueAddress}</span>
          )}
        </Fact>
      </dl>
      {details ? (
        <>
          {details.tickets.length ? (
            <section aria-labelledby="tickets" className="grid gap-3 border-t pt-5">
              <h3 id="tickets" className="text-sm font-semibold tracking-normal">
                {m.events_public_tickets()}
              </h3>
              {children}
            </section>
          ) : null}
          <OrderFacts front={front} details={details} ended={ended} />
        </>
      ) : failed ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : (
        <output className="block border-t pt-5 text-sm text-muted-foreground">
          {m.my_tickets_loading()}
        </output>
      )}
    </>
  )
}

/** The Orders the viewer placed with their invoices, whom to write to, and what happens to their money. */
function OrderFacts({
  front,
  details: { event, tickets, supportEmail, invoices, payments },
  ended,
}: {
  front: PersonalEvent
  details: TicketsPage
  ended: boolean
}) {
  const orders = tickets.filter(
    ({ orderId }, index) => orderId && tickets[index - 1]?.orderId !== orderId,
  )
  const paid = tickets.some((ticket) => ticket.priceCents > 0 && !ticket.cancelled)
  return (
    <>
      <dl className={facts}>
        {orders.map(({ orderId, orderNumber }) => {
          const totalCents = tickets
            .filter((ticket) => ticket.orderId === orderId)
            .reduce((total, ticket) => total + ticket.priceCents, 0)
          const invoice = invoices.find((each) => each.orderId === orderId)
          const payment = payments.find((each) => each.orderId === orderId)
          return (
            <Fact
              key={orderId}
              label={
                orderNumber === null
                  ? m.my_tickets_order()
                  : m.registration_order_invoice({ number: orderNumber })
              }
            >
              <span className="block font-semibold">
                {priceLabel(totalCents, event.currency)}
                {payment ? <> · {paymentLabel(payment, event.currency)}</> : null}
              </span>
              {invoice ? (
                <Link
                  to="/registrations/$registrationId/invoice"
                  params={{ registrationId: invoice.registrationId }}
                  preload={false}
                  target="_blank"
                >
                  {m.registration_invoice_view()}
                </Link>
              ) : null}
            </Fact>
          )
        })}
        <Fact label={m.my_tickets_questions()}>
          {supportEmail ? (
            <a className="block w-fit" href={`mailto:${supportEmail}`}>
              {supportEmail}
            </a>
          ) : null}
          <Link to="/events/$slug" params={{ slug: front.slug }}>
            {m.registration_email_view()}
          </Link>
        </Fact>
      </dl>
      {paid ? (
        <div className="grid gap-1 text-sm text-muted-foreground">
          {ended ? null : <p>{m.registration_paid_cancel()}</p>}
          <p>{m.registration_refund_policy()}</p>
        </div>
      ) : null}
    </>
  )
}

const facts = 'grid gap-x-6 gap-y-4.5 border-t pt-5 text-[15px] sm:grid-cols-2'

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
