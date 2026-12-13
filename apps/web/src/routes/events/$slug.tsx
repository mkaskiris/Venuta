import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { ClientOnly, createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { useId, useState } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Label } from '#/components/ui/label'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { invalidateRegistration, publishedEventQuery } from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import { formatInZone, toWallClock } from '#/modules/event/wall-clock'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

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
  const closed = cancelled || hasPassed(event.endsAt)
  const notice = cancelled ? m.events_status_cancelled() : m.events_public_ended()

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-bold">{event.title}</h1>
        <p className="text-muted-foreground">
          {m.events_public_hosted_by({ org: event.org.name })}
        </p>
        {closed ? <p className="font-medium">{notice}</p> : null}
      </header>
      {closed ? null : <Registration page={data} />}
      {event.description ? <p className="whitespace-pre-line">{event.description}</p> : null}
      <dl className="grid grid-cols-[8rem_1fr] gap-2 text-sm [&_dd]:whitespace-pre-line [&_dt]:text-muted-foreground">
        <dt>{m.events_field_starts_at()}</dt>
        <dd>
          {formatInZone(event.startsAt, timeZone)}
          <ClientOnly>
            <ViewerTimeText instant={event.startsAt} timeZone={timeZone} />
          </ClientOnly>
        </dd>
        <dt>{m.events_field_ends_at()}</dt>
        <dd>
          {formatInZone(event.endsAt, timeZone)}
          <ClientOnly>
            <ViewerTimeText instant={event.endsAt} timeZone={timeZone} />
          </ClientOnly>
        </dd>
        {location.kind === 'in_person' ? (
          <>
            <dt>{m.events_field_venue_name()}</dt>
            <dd>{location.venueName}</dd>
            <dt>{m.events_field_address()}</dt>
            <dd>{location.address}</dd>
          </>
        ) : (
          <>
            <dt>{m.events_field_location()}</dt>
            <dd>{m.events_location_online()}</dd>
            {viewer?.joinLink ? (
              <>
                <dt>{m.events_field_url()}</dt>
                <dd>{viewer.joinLink}</dd>
              </>
            ) : null}
          </>
        )}
      </dl>
      {viewer?.member ? (
        <Link
          to="/orgs/$orgSlug/events/$slug"
          params={{ orgSlug: event.org.slug, slug: event.slug }}
          className="block text-sm underline"
        >
          {m.events_public_manage()}
        </Link>
      ) : null}
    </main>
  )
}

function hasPassed(instant: Date) {
  return new Date(instant).getTime() <= Date.now()
}

type PublishedEventPage = Awaited<ReturnType<typeof client.event.getPublished>>

/**
 * The Event's Ticket Types with their prices, and registering on a free one,
 * buying a paid one, starting an unpaid Checkout again, cancelling a free one, or
 * why none is possible. A signed-out visitor signs in first and comes back here.
 */
function Registration({ page: { event, viewer } }: { page: PublishedEventPage }) {
  const queryClient = useQueryClient()
  // The URL itself, so terms that change while the page is open aren't accepted unseen.
  const [acceptedTermsUrl, setAcceptedTermsUrl] = useState<string | null>(null)
  const [needsInvoice, setNeedsInvoice] = useState(false)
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
    orpc.event.register.mutationOptions({ onSettled, onSuccess: toCheckout }),
  )
  const startAgain = useMutation(
    orpc.event.startCheckoutAgain.mutationOptions({ onSettled, onSuccess: toCheckout }),
  )
  const cancel = useMutation(orpc.event.cancelRegistration.mutationOptions({ onSettled }))
  const started = hasPassed(event.startsAt)
  const pending = register.isPending || startAgain.isPending || cancel.isPending
  const error =
    errorMessage(register.error) ?? errorMessage(startAgain.error) ?? errorMessage(cancel.error)

  function status() {
    if (viewer?.registered) {
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-4">
            <p className="font-medium">{m.registration_registered()}</p>
            {started || viewer.paid ? null : (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  register.reset()
                  cancel.mutate({ code: event.shortCode })
                }}
              >
                {cancel.isPending ? m.registration_cancelling() : m.registration_cancel()}
              </Button>
            )}
          </div>
          {viewer.invoicedRegistrationId ? (
            // Each visit asks Stripe for the link, so hovering must not preload it.
            <Link
              to="/registrations/$registrationId/invoice"
              params={{ registrationId: viewer.invoicedRegistrationId }}
              preload={false}
              target="_blank"
              className="block text-sm underline"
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
              <a href={`mailto:${viewer.supportEmail}`} className="underline">
                {viewer.supportEmail}
              </a>
            </p>
          ) : null}
        </div>
      )
    }
    if (viewer?.paymentPending) {
      return (
        <div className="space-y-2">
          <div className="flex items-center gap-4">
            <p className="font-medium">{m.registration_payment_pending()}</p>
            {started ? null : (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => {
                  register.reset()
                  startAgain.mutate({ code: event.shortCode, needsInvoice })
                }}
              >
                {startAgain.isPending
                  ? m.registration_starting_again()
                  : m.registration_start_again()}
              </Button>
            )}
          </div>
          {started ? null : <InvoiceOption checked={needsInvoice} onChange={setNeedsInvoice} />}
        </div>
      )
    }
    if (started) return <p className="font-medium">{m.registration_closed()}</p>
    if (event.soldOut) return <p className="font-medium">{m.registration_sold_out()}</p>
    if (!viewer) {
      return (
        <Button asChild>
          <Link to="/sign-in" search={{ redirect: `/events/${event.slug}` }}>
            {m.registration_sign_in_to_register()}
          </Link>
        </Button>
      )
    }
    return null
  }

  const open = viewer && !viewer.registered && !viewer.paymentPending && !started
  const canBuy =
    open && event.ticketTypes.some(({ priceCents, soldOut }) => priceCents > 0 && !soldOut)
  const asksTerms = Boolean(canBuy && termsUrl)

  return (
    <section className="space-y-2">
      {status()}
      <ul className="divide-y rounded-md border">
        {event.ticketTypes.map((ticketType) => (
          <li key={ticketType.id} className="flex items-center justify-between gap-4 p-3">
            <div>
              <p className="font-medium">{ticketType.name}</p>
              <p className="text-sm text-muted-foreground">
                {priceLabel(ticketType.priceCents, event.currency)}
              </p>
            </div>
            {ticketType.soldOut ? (
              // A sold-out Event says so once, above.
              event.soldOut ? null : (
                <p className="text-sm font-medium">{m.registration_sold_out()}</p>
              )
            ) : open ? (
              <Button
                disabled={pending || (ticketType.priceCents > 0 && asksTerms && !acceptedTerms)}
                onClick={() => {
                  cancel.reset()
                  startAgain.reset()
                  register.mutate({
                    code: event.shortCode,
                    ticketTypeId: ticketType.id,
                    acceptedTermsUrl: ticketType.priceCents > 0 && acceptedTerms ? termsUrl : null,
                    needsInvoice: ticketType.priceCents > 0 && needsInvoice,
                  })
                }}
              >
                {registerLabel(
                  ticketType.priceCents > 0,
                  register.isPending && register.variables?.ticketTypeId === ticketType.id,
                )}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {asksTerms ? (
        <Label>
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(change) => setAcceptedTermsUrl(change.target.checked ? termsUrl : null)}
          />
          <span>
            {m.registration_terms_accept()}{' '}
            <a href={termsUrl ?? undefined} target="_blank" rel="noreferrer" className="underline">
              {m.registration_terms_link()}
            </a>
          </span>
        </Label>
      ) : null}
      {canBuy ? <InvoiceOption checked={needsInvoice} onChange={setNeedsInvoice} /> : null}
      {(viewer?.registered ? viewer.paid : sellsPaid) ? (
        <p className="text-sm text-muted-foreground">{m.registration_refund_policy()}</p>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </section>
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

function registerLabel(paid: boolean, busy: boolean) {
  if (paid) return busy ? m.registration_buying() : m.registration_buy()
  return busy ? m.registration_registering() : m.registration_register()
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
