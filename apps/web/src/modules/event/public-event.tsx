import { isDefinedError } from '@orpc/client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClientOnly, Link } from '@tanstack/react-router'
import { maxTicketsPerOrder, type TicketAttendee } from '@venuta/core/rules'
import { CalendarDays, MapPin, Video } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CardContent, CardHeader, CardPerforation } from '#/components/ui/card'
import { Headline } from '#/components/ui/headline'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { StatusText } from '#/components/ui/status-text'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { invalidateRegistration } from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import { PublicAgenda } from '#/modules/event/public-agenda'
import { PublicSpeakers } from '#/modules/event/public-speakers'
import { TicketSwatch } from '#/modules/event/ticket'
import { TicketAttendees, useTicketAttendees } from '#/modules/event/ticket-attendees'
import { TicketSheet, useTicketSheet } from '#/modules/event/ticket-sheet'
import { type Stack, StackDots, TicketStack, useTicketStack } from '#/modules/event/ticket-stack'
import { formatInZone, toWallClock } from '#/modules/event/wall-clock'
import { useResetSession } from '#/modules/identity/auth-card'
import { CodeSignIn } from '#/modules/identity/code-sign-in'
import { OrgLogo } from '#/modules/organization/org-logo'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

type PublishedEventPage = Awaited<ReturnType<typeof client.event.getPublished>>

/**
 * The public page of an Event, as `viewer` sees it. With `preview`, a signed-out visitor's view
 * where nothing registers anyone.
 */
export function PublicEvent({
  page,
  preview = false,
}: {
  page: PublishedEventPage
  preview?: boolean
}) {
  const { event, viewer } = page
  const { location } = event
  const stack = useTicketStack(event.ticketTypes)
  const sheet = useTicketSheet()
  const cancelled = event.status === 'cancelled'
  const ended = !cancelled && hasPassed(event.endsAt)
  const format =
    location.kind === 'in_person' ? m.events_location_in_person() : m.events_location_online()
  const sellsTickets = !cancelled && !ended

  return (
    <>
      {event.coverUrl ? <CoverGlow src={event.coverUrl} /> : null}
      {/* Clipped, because a ticket leaving the stack can reach past a phone's edge. */}
      <div className="flex min-h-[calc(100dvh-4.25rem)] flex-col overflow-x-clip">
        <main className="mx-auto grid w-full max-w-6xl gap-x-15 px-5 pt-4 pb-10 wrap-anywhere sm:px-8 lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:pt-10">
          <div className="mx-auto mb-7 w-62.5 lg:w-full">
            <TicketStack stack={stack} event={event} />
            <div className="mt-5 lg:hidden">
              <StackDots stack={stack} />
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
                {ended ? <p className="font-semibold">{m.events_public_ended()}</p> : null}
                {!sellsTickets && viewer?.hasTickets ? (
                  <TicketsLink slug={event.slug} registered={viewer.registered} />
                ) : null}
              </div>
              <WhenAndWhere event={event} joinLink={viewer?.joinLink} />
            </div>
            {sellsTickets ? (
              <TicketSheet dialog={sheet.dialog}>
                <div className="mx-auto mt-4 w-35 lg:hidden">
                  <TicketStack stack={stack} event={event} />
                </div>
                <Registration key={event.shortCode} page={page} preview={preview} stack={stack} />
              </TicketSheet>
            ) : null}
            {event.description ? (
              <section className="space-y-3">
                <h2 className="text-2xl">{m.events_public_about()}</h2>
                <p className="max-w-[60ch] whitespace-pre-line">{event.description}</p>
              </section>
            ) : null}
            <PublicSpeakers speakers={event.speakers} eventSlug={preview ? null : event.slug} />
            <PublicAgenda event={event} linked={!preview} />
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
        {sellsTickets && stack.chosen ? (
          // Sticky and not fixed, so at the end of the page it sits below the last content.
          <div
            data-slot="ticket-bar"
            className="sticky bottom-0 z-20 mt-auto flex items-center gap-3 border-t bg-background/82 px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-sm backdrop-blur-lg lg:hidden"
          >
            <TicketSwatch look={stack.chosen.look} />
            <p className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{stack.chosen.name}</span>
              <span className="text-muted-foreground">
                {stack.chosen.soldOut
                  ? m.registration_sold_out()
                  : priceLabel(stack.chosen.priceCents, event.currency)}
              </span>
            </p>
            <Button size="lg" onClick={sheet.show}>
              {event.soldOut ||
              hasPassed(event.startsAt) ||
              viewer?.hasTickets ||
              viewer?.paymentPending
                ? m.events_public_see_tickets()
                : m.events_public_get_ticket()}
            </Button>
          </div>
        ) : null}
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

function TicketsLink({ slug, registered }: { slug: string; registered: boolean }) {
  return (
    <p className="font-semibold">
      {registered ? (
        <>
          <span>{m.registration_registered()}</span> ·{' '}
        </>
      ) : null}
      <Link to="/your-events/$slug" params={{ slug }}>
        {m.registration_view_tickets()}
      </Link>
    </p>
  )
}

function hasPassed(instant: Date) {
  return new Date(instant).getTime() <= Date.now()
}

/**
 * The ticket panel: the Event's Ticket Types with their prices, and registering on a
 * free one, buying a paid one, paying again for an unpaid Checkout, or why none is possible.
 * A signed-out visitor signs in before registering; in a preview every control is disabled.
 */
function Registration({
  page: { event, viewer },
  preview,
  stack,
}: {
  page: PublishedEventPage
  preview: boolean
  stack: Stack
}) {
  const queryClient = useQueryClient()
  const resetSession = useResetSession()
  const headingId = useId()
  const rowGroup = useId()
  // The URL itself, so terms that change while the page is open aren't accepted unseen.
  const [acceptedTermsUrl, setAcceptedTermsUrl] = useState<string | null>(null)
  const [needsInvoice, setNeedsInvoice] = useState(false)
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [details, setDetails] = useState<Record<string, TicketAttendee>>({})
  const [refusedKey, setRefusedKey] = useState<string | null>(null)
  const { data: buyer } = useQuery({
    ...orpc.me.queryOptions(),
    enabled: !!viewer && event.namedTickets,
  })
  const { termsUrl } = event.org
  const acceptedTerms = termsUrl !== null && acceptedTermsUrl === termsUrl
  const sellsPaid = event.ticketTypes.some((ticketType) => ticketType.priceCents > 0)
  // Refused or not, the page may be out of date, so it refetches either way.
  const onSettled = () => invalidateRegistration(queryClient, event.shortCode)
  const toCheckout = ({ checkoutUrl }: { checkoutUrl: string | null }) => {
    if (checkoutUrl) window.location.assign(checkoutUrl)
  }
  const register = useMutation(
    orpc.event.register.mutationOptions({
      onSettled,
      onSuccess: (result) => {
        setSelected({})
        setDetails({})
        attendees.uncheck()
        toCheckout(result)
      },
    }),
  )
  const startAgain = useMutation(
    orpc.event.startCheckoutAgain.mutationOptions({ onSettled, onSuccess: toCheckout }),
  )
  const started = hasPassed(event.startsAt)
  const pending = register.isPending || startAgain.isPending

  function status() {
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
    if (preview) return null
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
  const selection = available.filter(({ id }) => (quantities[id] ?? 0) > 0)
  const total = selection.reduce((sum, { id }) => sum + (quantities[id] ?? 0), 0)
  const namedTickets =
    event.namedTickets && viewer
      ? selection.flatMap(({ id, name, look }, line) =>
          Array.from({ length: quantities[id] ?? 0 }, (_, index) => {
            const key = `${id}-${index}`
            const prefill = line === 0 && index === 0 && !viewer.registered ? buyer : null
            const attendee = details[key] ?? {
              name: prefill?.name ?? '',
              email: prefill?.email ?? '',
            }
            return { key, ticketTypeId: id, type: name, look, attendee }
          }),
        )
      : []
  const attendees = useTicketAttendees(namedTickets)
  const registerError = errorMessage(register.error)
  const refusal =
    registerError && refusedKey && namedTickets.some(({ key }) => key === refusedKey)
      ? { key: refusedKey, message: registerError }
      : null
  const error = refusal ? null : (registerError ?? errorMessage(startAgain.error))
  function clearRefusal() {
    if (refusedKey === null) return
    setRefusedKey(null)
    register.reset()
  }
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
    <section aria-labelledby={headingId} className="flex flex-col gap-4 py-5">
      <CardHeader>
        <h2 id={headingId} className="text-2xl">
          {m.events_public_tickets()}
        </h2>
      </CardHeader>
      <CardContent className="space-y-4">
        {viewer?.hasTickets ? (
          <TicketsLink slug={event.slug} registered={viewer.registered} />
        ) : null}
        {viewer && (!viewer.registered || viewer.paymentPending) ? status() : null}
        <div role="radiogroup" aria-label={m.ticket_types_title()} className="-mx-6">
          <ul className="divide-y border-y">
            {event.ticketTypes.map((ticketType) => (
              <TicketTypeRow
                key={ticketType.id}
                ticketType={ticketType}
                price={priceLabel(ticketType.priceCents, event.currency)}
                group={rowGroup}
                chosen={ticketType === stack.chosen}
                onChoose={() => stack.choose(ticketType.id)}
              >
                {ticketType.soldOut ? (
                  // A sold-out Event says so once, above.
                  event.soldOut ? null : (
                    <p className="font-semibold text-muted-foreground">
                      {m.registration_sold_out()}
                    </p>
                  )
                ) : picking && quantities[ticketType.id] !== undefined ? (
                  <QuantityPicker
                    ticketType={ticketType}
                    value={quantities[ticketType.id] ?? 0}
                    total={total}
                    disabled={pending || preview}
                    onChange={(value) => {
                      setSelected({ ...quantities, [ticketType.id]: value })
                      clearRefusal()
                      attendees.uncheck()
                      if (value > 0) stack.choose(ticketType.id)
                    }}
                  />
                ) : null}
              </TicketTypeRow>
            ))}
          </ul>
        </div>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>
              <span className="wrap-anywhere">{error}</span>
              {isCode(register.error, 'TICKET_UNCLAIMED') ? (
                <TicketsLink slug={event.slug} registered={false} />
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}
        {picking && available.length ? (
          <form
            className="grid gap-3"
            // Its rules are core's; the browser's would let `ada@example` through.
            noValidate
            onSubmit={(submit) => {
              submit.preventDefault()
              if (!viewer || pending || !attendees.check()) return
              startAgain.reset()
              setRefusedKey(null)
              register.mutate(
                {
                  code: event.shortCode,
                  tickets: selection.map(({ id }) => ({
                    ticketTypeId: id,
                    quantity: quantities[id] ?? 0,
                    attendees: event.namedTickets
                      ? namedTickets
                          .filter(({ ticketTypeId }) => ticketTypeId === id)
                          .map(({ attendee }) => attendee)
                      : undefined,
                  })),
                  additional: viewer.registered,
                  acceptedTermsUrl: asksTerms && acceptedTerms ? termsUrl : null,
                  needsInvoice: paid && needsInvoice,
                },
                {
                  onError: (refused) => {
                    if (
                      !isDefinedError(refused) ||
                      (refused.code !== 'ATTENDEE_DUPLICATE' &&
                        refused.code !== 'ATTENDEE_REQUIRED')
                    )
                      return
                    const ticket = namedTickets[refused.data.ticket - 1]
                    if (!ticket) return
                    setRefusedKey(ticket.key)
                    attendees.open(ticket.key)
                  },
                },
              )
            }}
          >
            <p className="text-sm text-muted-foreground">
              {event.namedTickets
                ? m.registration_named_hint({ limit: maxTicketsPerOrder })
                : viewer?.registered
                  ? m.registration_additional_hint()
                  : m.registration_quantity_hint({ limit: maxTicketsPerOrder })}
            </p>
            {namedTickets.length ? (
              <TicketAttendees
                form={attendees.form}
                refusal={refusal}
                disabled={pending}
                onChange={(key, attendee) => {
                  setDetails({ ...details, [key]: attendee })
                  // Changing any ticket can settle it: a duplicate email is on two of them.
                  clearRefusal()
                }}
              />
            ) : null}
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
            {viewer || preview ? (
              <Button
                size="lg"
                disabled={preview || pending || total === 0 || (asksTerms && !acceptedTerms)}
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
    </section>
  )
}

/** A Ticket Type in the list, its look beside its name. Pressing it anywhere brings its ticket to the front. */
function TicketTypeRow({
  ticketType: { name, description, look },
  price,
  group,
  chosen,
  onChoose,
  children,
}: {
  ticketType: PublishedEventPage['event']['ticketTypes'][number]
  price: string
  group: string
  chosen: boolean
  onChoose: () => void
  children: ReactNode
}) {
  return (
    <li
      className={`relative grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 px-6 py-3.5 text-sm has-[[type=radio]:focus-visible]:outline-2 has-[[type=radio]:focus-visible]:-outline-offset-2 has-[[type=radio]:focus-visible]:outline-ring ${chosen ? 'bg-primary/12' : ''}`}
    >
      <TicketSwatch look={look} />
      <div className="min-w-0 wrap-anywhere">
        <label className="cursor-pointer text-[15px] font-semibold after:absolute after:inset-0">
          <input
            type="radio"
            name={group}
            checked={chosen}
            onChange={onChoose}
            className="sr-only"
          />
          {name}
        </label>
        {description ? (
          <p className="whitespace-pre-line text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <p className="text-lg font-bold tracking-[-0.02em]">{price}</p>
      {/* Above the label, which covers the row. */}
      {children ? <div className="relative min-w-17">{children}</div> : null}
    </li>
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
