import { ClientOnly, Link } from '@tanstack/react-router'
import { CalendarDays, MapPin, Video } from 'lucide-react'
import { Headline } from '#/components/ui/headline'
import { StatusText } from '#/components/ui/status-text'
import { BuyTickets, TicketsLink } from '#/modules/event/buy-tickets'
import { ticketPriceText } from '#/modules/event/price'
import { PublicAgenda } from '#/modules/event/public-agenda'
import { PublicPerformers } from '#/modules/event/public-performers'
import { Ticket } from '#/modules/event/ticket'
import { TicketBar } from '#/modules/event/ticket-bar'
import { admissionText } from '#/modules/event/ticket-date'
import { type PublishedEventPage, useTicketOrder } from '#/modules/event/ticket-order'
import { salesStamp, salesText } from '#/modules/event/ticket-sales'
import { TicketSheet, useTicketSheet } from '#/modules/event/ticket-sheet'
import { StackDots, TicketStack, useTicketStack } from '#/modules/event/ticket-stack'
import { formatInZone, hasPassed, toWallClock } from '#/modules/event/wall-clock'
import { OrgLogo } from '#/modules/organization/org-logo'
import { m } from '#/paraglide/messages'

type PublicEventProps = {
  page: PublishedEventPage
  /** The one in the page's URL, whether it works or not. */
  promoCode?: string | undefined
  preview?: boolean
}

/**
 * The public page of an Event, as `viewer` sees it. With `preview`, a signed-out visitor's view
 * where nothing registers anyone.
 */
export function PublicEvent(props: PublicEventProps) {
  // Another Event starts with its own choice of tickets.
  return <EventPage key={props.page.event.shortCode} {...props} />
}

function EventPage({ page, promoCode, preview = false }: PublicEventProps) {
  const { event, viewer } = page
  const { location } = event
  const onSale =
    event.ticketTypes.find((type) => type.sales.state === 'on_sale') ?? event.ticketTypes[0]
  const stack = useTicketStack(event.ticketTypes, { first: onSale?.id })
  const order = useTicketOrder(page, stack)
  // While Sessions are chosen, the ticket in front is the one they are for.
  const shownStack =
    order.step === 'sessions' ? { ...stack, choose: order.sessions.openType } : stack
  const sheet = useTicketSheet()
  const cancelled = event.status === 'cancelled'
  const ended = !cancelled && hasPassed(event.endsAt)
  const format =
    location.kind === 'in_person' ? m.events_location_in_person() : m.events_location_online()
  const sellsTickets = !cancelled && !ended
  const quantities = sellsTickets ? order.quantities : {}
  const attendee = order.shownAttendee
  const tickets = (
    <>
      {event.bannerUrl ? (
        // The stack's radios hide the tickets from screen readers, so the banner is named here.
        <img
          src={event.bannerUrl}
          alt={m.events_banner_alt({ title: event.title })}
          className="sr-only"
        />
      ) : null}
      <TicketStack
        stack={shownStack}
        label={m.ticket_types_title()}
        nameOf={(type) =>
          [
            type.name,
            admissionText(type.admits, event),
            ticketPriceText(type, event.currency),
            sellsTickets ? salesText(type.sales, event.timeZone) : null,
          ]
            .filter(Boolean)
            .join(', ')
        }
        face={(type, front) => (
          <Ticket
            look={type.look}
            orgName={event.org.name}
            ticketType={type.name}
            admits={type.admits}
            sessions={order.pickedFor(type.id)}
            startsAt={event.startsAt}
            endsAt={event.endsAt}
            timeZone={event.timeZone}
            bannerUrl={event.bannerUrl}
            stamp={sellsTickets ? salesStamp(type.sales, event.timeZone) : null}
            attendeeName={attendee?.ticketTypeId === type.id ? attendee.name : ''}
            quantity={front ? (quantities[type.id] ?? 0) : 0}
          />
        )}
      />
    </>
  )

  return (
    <>
      {event.coverUrl ? <CoverGlow src={event.coverUrl} /> : null}
      {/* Clipped, because a ticket leaving the stack can reach past a phone's edge. */}
      <div className="flex min-h-[calc(100dvh-4.25rem)] flex-col overflow-x-clip">
        <main className="mx-auto grid w-full max-w-6xl gap-x-15 px-5 pt-4 pb-10 wrap-anywhere sm:px-8 lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:pt-10">
          <div className="mx-auto mb-7 w-62.5 lg:w-full">
            {tickets}
            <div className="mt-5 lg:hidden">
              <StackDots stack={shownStack} />
            </div>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-9 lg:row-span-2">
            <div className="space-y-6">
              <div className="space-y-3">
                <p className="text-sm font-semibold text-accent-foreground">
                  {[event.category, format].filter(Boolean).join(' · ')}
                </p>
                <Headline>{event.title}</Headline>
                {cancelled ? <StatusText variant="cancelled" /> : null}
                {ended ? (
                  <div className="font-semibold">
                    <p>{m.events_public_ended()}</p>
                    <p>{m.registration_closed()}</p>
                  </div>
                ) : null}
                {!sellsTickets && viewer?.hasTickets ? (
                  <TicketsLink slug={event.slug} registered={viewer.registered} />
                ) : null}
              </div>
              <WhenAndWhere event={event} joinLink={viewer?.joinLink} />
            </div>
            {sellsTickets ? (
              <TicketSheet dialog={sheet.dialog}>
                <div
                  className={`mx-auto mt-4 lg:hidden ${order.step === 'tickets' ? 'w-35' : 'w-28'}`}
                >
                  {tickets}
                </div>
                <BuyTickets page={page} order={order} stack={stack} preview={preview} />
              </TicketSheet>
            ) : null}
            {event.description ? (
              <section className="space-y-3">
                <h2 className="text-2xl">{m.events_public_about()}</h2>
                <p className="max-w-[60ch] whitespace-pre-line">{event.description}</p>
              </section>
            ) : null}
            <PublicPerformers
              performers={event.performers}
              eventSlug={preview ? null : event.slug}
              promoCode={promoCode}
            />
            <PublicAgenda event={event} linked={!preview} promoCode={promoCode} />
          </div>
          <div className="mt-9 flex flex-wrap items-center justify-between gap-4 self-start border-t pt-5 lg:mt-0 lg:border-0 lg:pt-0">
            <div className="flex min-w-0 items-center gap-3">
              <OrgLogo org={event.org} size="md" />
              <p className="min-w-0 text-sm">
                <span className="block text-[13px] text-muted-foreground">
                  {m.events_public_hosted_by()}
                </span>{' '}
                <span className="font-semibold">{event.org.name}</span>
              </p>
            </div>
            {viewer?.member ? (
              <Link
                to="/orgs/$orgSlug/events/$slug"
                params={{ orgSlug: event.org.slug, slug: event.slug }}
                className="text-sm"
              >
                {m.events_public_manage()}
              </Link>
            ) : null}
          </div>
        </main>
        {cancelled ? null : (
          <TicketBar
            page={page}
            order={order}
            stack={stack}
            closed={ended}
            onOpen={() => {
              const { chosen } = stack
              const canAdd = chosen && order.quantities[chosen.id] !== undefined
              if (canAdd && !order.count && !preview && !order.repeat) {
                order.setQuantity(chosen.id, 1)
              }
              sheet.show()
            }}
          />
        )}
      </div>
    </>
  )
}

/**
 * The colours of an Event's cover, blurred behind the top of the page and its header. The middle
 * layer lifts a cover's dark parts in light mode and holds back its bright ones in dark mode, so
 * every text colour of the page stays readable over any cover.
 */
function CoverGlow({ src }: { src: string }) {
  return (
    <div
      aria-hidden="true"
      data-slot="cover-glow"
      className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-190 overflow-hidden mask-[linear-gradient(#000_40%,#0000)]"
    >
      <div
        className="absolute -inset-40 bg-cover bg-center blur-[70px] saturate-150"
        style={{ backgroundImage: `url(${JSON.stringify(src)})` }}
      />
      <div className="absolute inset-0 bg-[#a0a0a0] mix-blend-lighten dark:bg-[#808080] dark:mix-blend-darken" />
      <div className="absolute inset-0 bg-background/74 dark:bg-background/56" />
    </div>
  )
}

function WhenAndWhere({
  event: { startsAt, endsAt, timeZone, location },
  joinLink,
}: {
  event: PublishedEventPage['event']
  joinLink: string | null | undefined
}) {
  const online = location.kind === 'online'
  return (
    <dl className="grid gap-3 text-sm [&_dd]:min-w-0 [&>div]:grid [&>div]:grid-cols-[auto_minmax(0,1fr)] [&>div]:gap-x-3.5 [&>div]:items-center">
      <div>
        <dt className={iconTile}>
          <CalendarDays aria-hidden className="size-5" />
          <span className="sr-only">{m.events_public_when()}</span>
        </dt>
        <dd>
          <span className="block text-[15px] font-semibold">
            {formatInZone(startsAt, timeZone)}
          </span>
          <span className="block text-muted-foreground">
            {m.events_public_until({ time: formatInZone(endsAt, timeZone) })}
          </span>
          <ClientOnly>
            <ViewerTimeText startsAt={startsAt} endsAt={endsAt} timeZone={timeZone} />
          </ClientOnly>
        </dd>
      </div>
      <div>
        <dt className={iconTile}>
          {online ? (
            <Video aria-hidden className="size-5" />
          ) : (
            <MapPin aria-hidden className="size-5" />
          )}
          <span className="sr-only">{m.events_public_where()}</span>
        </dt>
        <dd>
          <span className="block text-[15px] font-semibold">
            {online ? m.events_location_online() : location.venueName}
          </span>
          {online ? (
            joinLink && (
              <a href={joinLink} target="_blank" rel="noreferrer">
                {joinLink}
              </a>
            )
          ) : (
            <span className="block whitespace-pre-line text-muted-foreground">
              {location.address}
            </span>
          )}
        </dd>
      </div>
    </dl>
  )
}

const iconTile = 'grid size-10.5 place-items-center rounded-md border bg-muted'

/**
 * The Event's times in the viewer's own time zone, when its clock differs there. Only the
 * browser knows that zone, so callers render it in `ClientOnly`.
 */
function ViewerTimeText({
  startsAt,
  endsAt,
  timeZone,
}: {
  startsAt: Date
  endsAt: Date
  timeZone: string
}) {
  const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const times = [startsAt, endsAt].map((instant) => new Date(instant))
  if (times.every((at) => toWallClock(at, viewerZone) === toWallClock(at, timeZone))) return null
  return (
    <span className="block text-muted-foreground">
      {m.events_public_your_time({
        time: times.map((at) => formatInZone(at, viewerZone)).join(' – '),
      })}
    </span>
  )
}
