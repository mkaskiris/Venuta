import { isDefinedError } from '@orpc/client'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { ClientOnly, createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { maxTicketsPerOrder, shortCodeOf } from '@venuta/core/rules'
import { type ReactNode, useId, useState } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardHeader, CardPerforation, StubPanel } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { StatusText } from '#/components/ui/status-text'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import {
  invalidateRegistration,
  publishedEventQuery,
  ticketCodesQuery,
} from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import { ticketCode } from '#/modules/event/ticket-code'
import { formatInZone, toWallClock } from '#/modules/event/wall-clock'
import { useResetSession } from '#/modules/identity/auth-card'
import { CodeSignIn } from '#/modules/identity/code-sign-in'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/**
 * A Published or Cancelled Event's public page, for anyone. Only the short code after the
 * last hyphen finds it; any other title part moves permanently to the current slug.
 */
export const Route = createFileRoute('/events/$slug')({
  ssr: true,
  loader: async ({ context, params: { slug } }) => {
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const page = await context.queryClient.fetchQuery(publishedEventQuery(code)).catch((error) => {
      if (isCode(error, 'NOT_FOUND')) throw notFound()
      throw error
    })
    if (page.event.slug !== slug) {
      throw redirect({ to: '/events/$slug', params: { slug: page.event.slug }, statusCode: 301 })
    }
    return { title: page.event.title }
  },
  head: ({ loaderData }) => ({
    meta: loaderData ? [{ title: `${loaderData.title} · Venuta` }] : [],
  }),
  component: PublicEvent,
})

function PublicEvent() {
  const { slug } = Route.useParams()
  const { data } = useSuspenseQuery({
    ...publishedEventQuery(shortCodeOf(slug) ?? ''),
    // The loader just fetched it.
    refetchOnMount: false,
  })
  const { event, viewer } = data
  const { location, timeZone } = event
  const cancelled = event.status === 'cancelled'
  const ended = !cancelled && hasPassed(event.endsAt)
  const format =
    location.kind === 'in_person' ? m.events_location_in_person() : m.events_location_online()

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-8">
      <section className="grid gap-8 border-b-2 border-foreground py-8 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-12">
        <div className="flex min-w-0 flex-col justify-end gap-4">
          <p className="flex items-center gap-3.5 text-[13px] font-semibold tracking-[0.09em] uppercase before:h-2.5 before:w-9 before:shrink-0 before:bg-gold">
            {[event.category, format].filter(Boolean).join(' · ')}
          </p>
          <PosterHeadline>{event.title}</PosterHeadline>
          {cancelled ? <StatusText variant="cancelled" /> : null}
          {ended ? <p className="font-semibold">{m.events_public_ended()}</p> : null}
        </div>
        <TicketStub startsAt={event.startsAt} timeZone={timeZone} orgName={event.org.name} />
      </section>
      <div className="grid gap-8 py-8 lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-x-12">
        <dl className="grid gap-x-8 gap-y-4 border-b pb-8 sm:grid-cols-2 [&_dd]:whitespace-pre-line [&_dt]:text-[13px] [&_dt]:font-semibold [&_dt]:tracking-[0.09em] [&_dt]:text-muted-foreground [&_dt]:uppercase">
          <div>
            <dt>{m.events_field_starts_at()}</dt>
            <dd>
              {formatInZone(event.startsAt, timeZone)}
              <ClientOnly>
                <ViewerTimeText instant={event.startsAt} timeZone={timeZone} />
              </ClientOnly>
            </dd>
          </div>
          <div>
            <dt>{m.events_field_ends_at()}</dt>
            <dd>
              {formatInZone(event.endsAt, timeZone)}
              <ClientOnly>
                <ViewerTimeText instant={event.endsAt} timeZone={timeZone} />
              </ClientOnly>
            </dd>
          </div>
          {location.kind === 'in_person' ? (
            <>
              <div>
                <dt>{m.events_field_venue_name()}</dt>
                <dd>{location.venueName}</dd>
              </div>
              <div>
                <dt>{m.events_field_address()}</dt>
                <dd>{location.address}</dd>
              </div>
            </>
          ) : (
            <>
              <div>
                <dt>{m.events_field_location()}</dt>
                <dd>{m.events_location_online()}</dd>
              </div>
              {viewer?.joinLink ? (
                <div>
                  <dt>{m.events_field_url()}</dt>
                  <dd className="wrap-anywhere">
                    <a href={viewer.joinLink} target="_blank" rel="noreferrer">
                      {viewer.joinLink}
                    </a>
                  </dd>
                </div>
              ) : null}
            </>
          )}
        </dl>
        {cancelled || ended ? null : (
          <div className="lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:self-start">
            <Registration key={event.shortCode} page={data} />
          </div>
        )}
        {event.description ? (
          <section className="space-y-3">
            <h2 className="text-2xl">{m.events_public_about()}</h2>
            <p className="max-w-[60ch] whitespace-pre-line">{event.description}</p>
          </section>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-5">
          <Host name={event.org.name} logo={event.org.logo} />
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
      </div>
    </main>
  )
}

/** The cover with no photo: a gold ticket stub with the Org, the start date and its time. */
function TicketStub({
  startsAt,
  timeZone,
  orgName,
}: {
  startsAt: Date
  timeZone: string
  orgName: string
}) {
  const at = new Date(startsAt)
  const part = (options: Intl.DateTimeFormatOptions) =>
    at.toLocaleString(getLocale(), { ...options, timeZone })
  const stamp = 'flex justify-between gap-3 text-[13px] font-semibold tracking-[0.09em] uppercase'
  return (
    <StubPanel barcode className="min-h-64">
      <p className={`${stamp} border-b border-current pb-3`}>
        <span className="truncate">{orgName}</span>
      </p>
      <p className="text-center font-display text-[clamp(4.5rem,20vw,6.5rem)] leading-none whitespace-nowrap uppercase">
        {part({ day: 'numeric' })} {part({ month: 'short' })}
      </p>
      <p className={`${stamp} border-t border-current pt-3`}>
        <span>
          {part({ weekday: 'short' })} · {part({ year: 'numeric' })}
        </span>
        <span>{part({ hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>
      </p>
    </StubPanel>
  )
}

/** "Hosted by" the Org, beside its logo or, without one, a monogram of its name. */
function Host({ name, logo }: { name: string; logo: string | null }) {
  const monogram = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join('')
  return (
    <div className="flex items-center gap-3">
      {logo ? (
        <img src={logo} alt="" className="size-10 object-contain" />
      ) : (
        <span
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center border border-[#47433c] bg-black font-display text-lg text-gold uppercase"
        >
          {monogram}
        </span>
      )}
      <p className="text-sm">
        <span className="block text-[13px] text-muted-foreground">
          {m.events_public_hosted_by()}
        </span>{' '}
        <span className="font-semibold">{name}</span>
      </p>
    </div>
  )
}

function hasPassed(instant: Date) {
  return new Date(instant).getTime() <= Date.now()
}

type PublishedEventPage = Awaited<ReturnType<typeof client.event.getPublished>>

/**
 * The ticket panel: the Event's Ticket Types with their prices, and registering on a
 * free one, buying a paid one, paying again for an unpaid Checkout, or why none is possible,
 * above the viewer's tickets. A signed-out visitor signs in before registering.
 */
function Registration({ page: { event, viewer } }: { page: PublishedEventPage }) {
  const queryClient = useQueryClient()
  const resetSession = useResetSession()
  const headingId = useId()
  // The URL itself, so terms that change while the page is open aren't accepted unseen.
  const [acceptedTermsUrl, setAcceptedTermsUrl] = useState<string | null>(null)
  const [needsInvoice, setNeedsInvoice] = useState(false)
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [details, setDetails] = useState<Record<string, { name: string; email: string }>>({})
  const { data: buyer } = useQuery({
    ...orpc.me.queryOptions(),
    enabled: !!viewer && event.namedTickets,
  })
  const { termsUrl } = event.org
  const acceptedTerms = termsUrl !== null && acceptedTermsUrl === termsUrl
  const sellsPaid = event.ticketTypes.some((ticketType) => ticketType.priceCents > 0)
  // Refused or not, the page may be out of date, so it refetches either way.
  const onSettled = () => invalidateRegistration(queryClient, event.shortCode)
  // A paid Ticket Type is paid on Stripe's page, which brings the buyer back here.
  const toCheckout = ({ checkoutUrl }: { checkoutUrl: string | null }) => {
    if (checkoutUrl) window.location.assign(checkoutUrl)
  }
  const register = useMutation(
    orpc.event.register.mutationOptions({
      onSettled,
      onSuccess: (result) => {
        setSelected({})
        setDetails({})
        toCheckout(result)
      },
    }),
  )
  const startAgain = useMutation(
    orpc.event.startCheckoutAgain.mutationOptions({ onSettled, onSuccess: toCheckout }),
  )
  const started = hasPassed(event.startsAt)
  const pending = register.isPending || startAgain.isPending
  const error = errorMessage(register.error) ?? errorMessage(startAgain.error)

  function status() {
    if (viewer?.registered) {
      return (
        <div className="space-y-3">
          <StatusLine
            title={m.registration_registered()}
            status={<StatusText variant={viewer.paid ? 'paid' : 'free'} />}
          />
          {viewer.invoicedRegistrationId ? (
            // Each visit asks Stripe for the link, so hovering must not preload it.
            <Link
              to="/registrations/$registrationId/invoice"
              params={{ registrationId: viewer.invoicedRegistrationId }}
              preload={false}
              target="_blank"
              className="block text-sm"
            >
              {m.registration_invoice_view()}
            </Link>
          ) : null}
          {viewer.paid && !started ? (
            <p className="text-sm text-muted-foreground">{m.registration_paid_cancel()}</p>
          ) : null}
          {viewer.supportEmail ? (
            <p className="text-sm text-muted-foreground">
              {m.registration_support()}{' '}
              <a href={`mailto:${viewer.supportEmail}`}>{viewer.supportEmail}</a>
            </p>
          ) : null}
        </div>
      )
    }
    if (viewer?.paymentPending) {
      const canPay = viewer.canResumeCheckout && !started
      return (
        <div className="space-y-3">
          <StatusLine
            title={m.registration_payment_pending()}
            status={<StatusText variant="paymentPending" />}
            action={
              !canPay ? null : (
                <Button
                  disabled={pending}
                  onClick={() => {
                    register.reset()
                    startAgain.mutate({ code: event.shortCode, needsInvoice })
                  }}
                >
                  {startAgain.isPending
                    ? m.registration_starting_again()
                    : m.registration_pay_again()}
                </Button>
              )
            }
          />
          {canPay ? <InvoiceOption checked={needsInvoice} onChange={setNeedsInvoice} /> : null}
        </div>
      )
    }
    const cancelled = viewer?.cancelled ? (
      <StatusLine title={m.registration_cancelled()} status={<StatusText variant="cancelled" />} />
    ) : null
    if (started) return [cancelled, <StatusLine key="closed" title={m.registration_closed()} />]
    if (event.soldOut) {
      return [cancelled, <StatusLine key="sold-out" title={m.registration_sold_out()} />]
    }
    if (!viewer) {
      return (
        <div className="grid gap-3">
          <p className="font-semibold">{m.registration_sign_in_to_register()}</p>
          <CodeSignIn onSignedIn={resetSession} />
          <Button asChild variant="outline">
            <Link to="/sign-in" search={{ redirect: `/events/${event.slug}` }}>
              {m.auth_use_password()}
            </Link>
          </Button>
        </div>
      )
    }
    return cancelled
  }

  const picking = !viewer?.paymentPending && !started
  const available = event.ticketTypes.filter(
    (type) => !type.soldOut && (!viewer?.registered || type.priceCents === 0),
  )
  const defaultQuantity = available.length === 1 && !viewer?.registered ? 1 : 0
  // Refetched limits also apply to a selection made before another Buyer took a place.
  const quantities = Object.fromEntries(
    available.map((type) => [
      type.id,
      Math.min(selected[type.id] ?? defaultQuantity, type.maxQuantity),
    ]),
  )
  const selection = available
    .filter(({ id }) => (quantities[id] ?? 0) > 0)
    .map(({ id, name }, line) => {
      const quantity = quantities[id] ?? 0
      const places =
        event.namedTickets && viewer
          ? Array.from({ length: quantity }, (_, index) => {
              const key = `${id}-${index}`
              const prefill = line === 0 && index === 0 && !viewer.registered ? buyer : null
              const attendee = details[key] ?? {
                name: prefill?.name ?? '',
                email: prefill?.email ?? '',
              }
              return { key, type: name, attendee }
            })
          : []
      return { ticketTypeId: id, quantity, places }
    })
  const total = selection.reduce((sum, ticket) => sum + ticket.quantity, 0)
  const places = selection.flatMap((line) => line.places)
  const totalCents = available.reduce(
    (sum, type) => sum + type.priceCents * (quantities[type.id] ?? 0),
    0,
  )
  const paid = totalCents > 0
  const asksTerms = paid && termsUrl !== null
  const showsRefundPolicy = viewer?.registered ? viewer.paid : sellsPaid

  function submitLabel() {
    if (paid) {
      return register.isPending
        ? m.registration_buying()
        : m.registration_buy({ total: priceLabel(totalCents, event.currency) })
    }
    if (register.isPending) return m.registration_registering()
    return viewer?.registered ? m.registration_more() : m.registration_register()
  }

  return (
    <section aria-labelledby={headingId}>
      <Card>
        <CardHeader>
          <h2 id={headingId} className="text-2xl">
            {m.events_public_tickets()}
          </h2>
        </CardHeader>
        <CardContent className="space-y-4">
          {viewer ? status() : null}
          {viewer?.tickets.length ? (
            <YourTickets
              tickets={viewer.tickets}
              code={event.shortCode}
              canEdit={!started}
              inPerson={event.location.kind === 'in_person'}
            />
          ) : null}
          <ul className="divide-y border-y">
            {event.ticketTypes.map((ticketType) => (
              <li
                key={ticketType.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-3 py-4"
              >
                <div className="min-w-0">
                  <p className="font-semibold wrap-anywhere">{ticketType.name}</p>
                  {ticketType.description ? (
                    <p className="text-sm whitespace-pre-line text-muted-foreground wrap-anywhere">
                      {ticketType.description}
                    </p>
                  ) : null}
                </div>
                <p className="font-display text-xl uppercase">
                  {priceLabel(ticketType.priceCents, event.currency)}
                </p>
                {ticketType.soldOut ? (
                  // A sold-out Event says so once, above.
                  event.soldOut ? null : (
                    <p className="col-span-2 text-sm font-semibold">{m.registration_sold_out()}</p>
                  )
                ) : picking && quantities[ticketType.id] !== undefined ? (
                  <div className="col-span-2">
                    <QuantityPicker
                      ticketType={ticketType}
                      value={quantities[ticketType.id] ?? 0}
                      total={total}
                      disabled={pending}
                      onChange={(value) => setSelected({ ...quantities, [ticketType.id]: value })}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>
                <span className="wrap-anywhere">{error}</span>
              </AlertDescription>
            </Alert>
          ) : null}
          {picking && available.length ? (
            <form
              className="grid gap-3"
              onSubmit={(submit) => {
                submit.preventDefault()
                if (!viewer || pending) return
                startAgain.reset()
                register.mutate({
                  code: event.shortCode,
                  tickets: selection.map(({ places, ...ticket }) => ({
                    ...ticket,
                    attendees: event.namedTickets
                      ? places.map((place) => place.attendee)
                      : undefined,
                  })),
                  additional: viewer.registered,
                  acceptedTermsUrl: asksTerms && acceptedTerms ? termsUrl : null,
                  needsInvoice: paid && needsInvoice,
                })
              }}
            >
              <p className="text-sm text-muted-foreground">
                {event.namedTickets
                  ? m.registration_named_hint({ limit: maxTicketsPerOrder })
                  : viewer?.registered
                    ? m.registration_additional_hint()
                    : m.registration_quantity_hint({ limit: maxTicketsPerOrder })}
              </p>
              {places.map(({ key, type, attendee }, index) => (
                <fieldset key={key} disabled={pending} className="grid min-w-0 gap-2 border-t py-2">
                  <legend className="pr-2 text-sm font-semibold wrap-anywhere">
                    {m.registration_ticket_heading({ ticket: index + 1, type })}
                  </legend>
                  <Label htmlFor={`${key}-name`}>{m.attendees_name()}</Label>
                  <Input
                    id={`${key}-name`}
                    required
                    pattern=".*\S.*"
                    maxLength={100}
                    autoComplete="off"
                    value={attendee.name}
                    onChange={(change) =>
                      setDetails({ ...details, [key]: { ...attendee, name: change.target.value } })
                    }
                  />
                  <Label htmlFor={`${key}-email`}>{m.attendees_email()}</Label>
                  <Input
                    id={`${key}-email`}
                    required
                    type="email"
                    maxLength={254}
                    autoComplete="off"
                    value={attendee.email}
                    onChange={(change) =>
                      setDetails({ ...details, [key]: { ...attendee, email: change.target.value } })
                    }
                  />
                </fieldset>
              ))}
              {viewer && asksTerms ? (
                <Label>
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(change) =>
                      setAcceptedTermsUrl(change.target.checked ? termsUrl : null)
                    }
                  />
                  <span>
                    {m.registration_terms_accept()}{' '}
                    <a href={termsUrl ?? undefined} target="_blank" rel="noreferrer">
                      {m.registration_terms_link()}
                    </a>
                  </span>
                </Label>
              ) : null}
              {viewer && paid ? (
                <InvoiceOption checked={needsInvoice} onChange={setNeedsInvoice} />
              ) : null}
              {viewer ? (
                <Button
                  size="lg"
                  disabled={pending || total === 0 || (asksTerms && !acceptedTerms)}
                  type="submit"
                >
                  {submitLabel()}
                </Button>
              ) : null}
            </form>
          ) : null}
          {!viewer ? status() : null}
        </CardContent>
        {sellsPaid || showsRefundPolicy ? (
          <>
            <CardPerforation />
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              {sellsPaid ? <p>{m.registration_prices_include_vat()}</p> : null}
              {showsRefundPolicy ? <p>{m.registration_refund_policy()}</p> : null}
            </CardContent>
          </>
        ) : null}
      </Card>
    </section>
  )
}

type YourTicket = NonNullable<PublishedEventPage['viewer']>['tickets'][number]

/**
 * The viewer's tickets. Until the Event starts, the Buyer names or renames an unclaimed one,
 * and cancels any free one; an attendee cancels their own free one. A checked-in one is locked.
 * At an in-person Event, each one its holder may show at the door has its QR code, which only
 * the browser fetches, so no server-rendered page holds one.
 */
function YourTickets({
  tickets,
  code,
  canEdit,
  inPerson,
}: {
  tickets: YourTicket[]
  code: string
  canEdit: boolean
  inPerson: boolean
}) {
  const [editing, setEditing] = useState<string | null>(null)
  // A Reload remounts the form with the refetched ticket and its version.
  const [loads, setLoads] = useState(0)
  const { data: codes } = useQuery({ ...ticketCodesQuery(code), enabled: inPerson })
  const tokenOf = (ticket: YourTicket) =>
    codes?.find((seat) => seat.id === ticket.id)?.checkInToken ?? null
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">{m.registration_your_tickets()}</h3>
      {codes?.length ? (
        <p className="text-sm text-muted-foreground">{m.registration_ticket_codes_hint()}</p>
      ) : null}
      <ol className="space-y-1 text-sm">
        {tickets.map((ticket, index) => (
          <li
            key={ticket.id}
            className={
              index > 0 && tickets[index - 1]?.orderId !== ticket.orderId
                ? 'border-t border-dashed pt-2'
                : undefined
            }
          >
            <div className="flex items-center justify-between gap-3">
              <span className="wrap-anywhere">{ticket.ticketType}</span>
              <span className="flex items-center gap-2">
                <span className="text-right text-muted-foreground wrap-anywhere">
                  {holderOf(ticket)}
                  {!ticket.own && ticket.attendeeName !== null ? (
                    <span className="block text-xs">
                      {ticket.claimed ? m.attendees_claimed() : m.attendees_unclaimed()}
                    </span>
                  ) : null}
                </span>
                {canEdit && ticket.edit && editing !== ticket.id ? (
                  <Button
                    variant="outline"
                    size="xs"
                    aria-label={m.registration_ticket_edit_label({ type: ticket.ticketType })}
                    onClick={() => setEditing(ticket.id)}
                  >
                    {m.registration_ticket_edit()}
                  </Button>
                ) : null}
                {canEdit &&
                ticket.priceCents === 0 &&
                !ticket.checkedIn &&
                editing !== ticket.id ? (
                  <CancelTicket code={code} ticket={ticket} />
                ) : null}
              </span>
            </div>
            {ticket.checkedIn ? (
              <p className="text-xs text-muted-foreground">{m.registration_ticket_checked_in()}</p>
            ) : null}
            <TicketCode
              checkInToken={editing === ticket.id ? null : tokenOf(ticket)}
              label={m.registration_ticket_code_label({
                ticket: index + 1,
                type: ticket.ticketType,
                holder: holderOf(ticket),
              })}
            />
            {canEdit && ticket.edit && editing === ticket.id ? (
              <AttendeeForm
                key={loads}
                code={code}
                ticket={ticket}
                edit={ticket.edit}
                onReload={() => setLoads(loads + 1)}
                onClose={() => setEditing(null)}
              />
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

function holderOf(ticket: YourTicket) {
  return ticket.own ? m.registration_yours() : (ticket.attendeeName ?? m.attendees_unnamed())
}

/**
 * The QR code of a seat's `checkInToken`, when the viewer may show one: dark modules on white
 * with the 4-module quiet zone scanners need, in any colour scheme.
 */
function TicketCode({ checkInToken, label }: { checkInToken: string | null; label: string }) {
  if (!checkInToken) return null
  const { size, path } = ticketCode(checkInToken)
  const quietZone = 4
  const side = size + 2 * quietZone
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`${-quietZone} ${-quietZone} ${side} ${side}`}
      shapeRendering="crispEdges"
      className="my-2 size-40"
    >
      <rect x={-quietZone} y={-quietZone} width={side} height={side} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}

/** Cancels one free ticket once the viewer confirms, saying who will be emailed. */
function CancelTicket({ code, ticket }: { code: string; ticket: YourTicket }) {
  const queryClient = useQueryClient()
  const holder = holderOf(ticket)
  const cancel = useMutation(
    orpc.event.cancelRegistration.mutationOptions({
      // On failure too: the page may be out of date, e.g. an organizer already cancelled it.
      onSettled: () => invalidateRegistration(queryClient, code),
    }),
  )
  return (
    <ConfirmCancel
      trigger={
        <Button
          variant="outline"
          size="xs"
          aria-label={m.registration_ticket_cancel_label({ type: ticket.ticketType, holder })}
        >
          {m.registration_ticket_cancel()}
        </Button>
      }
      title={m.registration_ticket_cancel_title({ type: ticket.ticketType })}
      description={[
        ...(!ticket.own && ticket.attendeeName
          ? [m.registration_ticket_cancel_email({ name: ticket.attendeeName })]
          : []),
        m.registration_ticket_cancel_final(),
      ]}
      keepLabel={m.registration_ticket_cancel_keep()}
      confirmLabel={m.registration_ticket_cancel_confirm()}
      pendingLabel={m.registration_cancelling()}
      mutation={cancel}
      onConfirm={(close) =>
        cancel.mutate({ code, registrationId: ticket.id }, { onSuccess: close })
      }
    />
  )
}

/** Names or renames the Attendee of an unclaimed ticket, from the version it opened with. */
function AttendeeForm({
  code,
  ticket,
  edit,
  onReload,
  onClose,
}: {
  code: string
  ticket: YourTicket
  edit: NonNullable<YourTicket['edit']>
  onReload: () => void
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const id = useId()
  // A background refetch must not change the version this edit started from (ADR 0005).
  const [version] = useState(edit.version)
  const [attendee, setAttendee] = useState({
    name: ticket.attendeeName ?? '',
    email: edit.email ?? '',
  })
  const save = useMutation(
    orpc.event.editAttendee.mutationOptions({
      onSuccess: async () => {
        await invalidateRegistration(queryClient, code)
        onClose()
      },
    }),
  )
  const conflict = isDefinedError(save.error) && save.error.code === 'REGISTRATION_CONFLICT'
  const reload = useMutation({
    mutationFn: () => queryClient.fetchQuery({ ...publishedEventQuery(code), staleTime: 0 }),
    onSuccess: onReload,
  })
  const error = conflict ? null : errorMessage(save.error)
  return (
    <form
      className="grid gap-2 py-2"
      onSubmit={(submit) => {
        submit.preventDefault()
        if (save.isPending) return
        save.mutate({ code, registrationId: ticket.id, version, attendee })
      }}
    >
      <fieldset disabled={save.isPending} className="grid min-w-0 gap-2">
        <Label htmlFor={`${id}-name`}>{m.attendees_name()}</Label>
        <Input
          id={`${id}-name`}
          required
          pattern=".*\S.*"
          maxLength={100}
          autoComplete="off"
          value={attendee.name}
          onChange={(change) => setAttendee({ ...attendee, name: change.target.value })}
        />
        <Label htmlFor={`${id}-email`}>{m.attendees_email()}</Label>
        <Input
          id={`${id}-email`}
          required
          type="email"
          maxLength={254}
          autoComplete="off"
          value={attendee.email}
          onChange={(change) => setAttendee({ ...attendee, email: change.target.value })}
        />
        <p className="text-muted-foreground">{m.registration_ticket_edit_hint()}</p>
      </fieldset>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>
            <span className="wrap-anywhere">{error}</span>
          </AlertDescription>
        </Alert>
      ) : null}
      {conflict ? (
        <Alert variant="destructive">
          <AlertDescription>
            <p>{reload.isError ? m.auth_something_wrong() : m.registration_conflict()}</p>
            <Button
              type="button"
              variant="outline"
              disabled={reload.isPending}
              onClick={() => reload.mutate()}
            >
              {m.events_reload()}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={save.isPending || conflict}>
          {save.isPending ? m.registration_ticket_saving() : m.registration_ticket_save()}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={save.isPending} onClick={onClose}>
          {m.registration_ticket_edit_cancel()}
        </Button>
      </div>
    </form>
  )
}

const quantityOptions = Array.from({ length: maxTicketsPerOrder + 1 }, (_, quantity) => quantity)

function QuantityPicker({
  ticketType,
  value,
  total,
  disabled,
  onChange,
}: {
  ticketType: PublishedEventPage['event']['ticketTypes'][number]
  value: number
  total: number
  disabled: boolean
  onChange: (value: number) => void
}) {
  const limit = Math.min(ticketType.maxQuantity, maxTicketsPerOrder - total + value)
  return (
    <Label>
      {m.registration_quantity()}
      <NativeSelect
        aria-label={m.registration_quantity_for({ name: ticketType.name })}
        disabled={disabled}
        value={value}
        onChange={(change) => onChange(Number(change.target.value))}
      >
        {quantityOptions.slice(0, limit + 1).map((quantity) => (
          <NativeSelectOption key={quantity} value={quantity}>
            {quantity}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Label>
  )
}

/** A Registration state: what it means for the viewer, its status and what they can do. */
function StatusLine({
  title,
  status,
  action,
}: {
  title: string
  status?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="space-y-1">
        <p className="font-semibold">{title}</p>
        {status}
      </div>
      {action}
    </div>
  )
}

/** Asks, before Checkout, whether the buyer needs an invoice: one can't be requested after paying. */
function InvoiceOption({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const hintId = useId()
  return (
    <div className="space-y-1">
      <Label>
        <input
          type="checkbox"
          checked={checked}
          aria-describedby={hintId}
          onChange={(change) => onChange(change.target.checked)}
        />
        {m.registration_invoice_needed()}
      </Label>
      <p id={hintId} className="text-sm text-muted-foreground">
        {m.registration_invoice_hint()}
      </p>
    </div>
  )
}

/**
 * `instant` in the viewer's own time zone, when its wall-clock time there
 * differs from the Event's. Only the browser knows that zone, so callers
 * render it in `ClientOnly`.
 */
function ViewerTimeText({ instant, timeZone }: { instant: Date; timeZone: string }) {
  const at = new Date(instant)
  const viewerZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (toWallClock(at, viewerZone) === toWallClock(at, timeZone)) return null
  return (
    <span className="block text-muted-foreground">
      {m.events_public_your_time({ time: formatInZone(at, viewerZone) })}
    </span>
  )
}
