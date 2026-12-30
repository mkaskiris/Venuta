import { Link } from '@tanstack/react-router'
import { maxTicketsPerOrder } from '@venuta/core/rules'
import { ArrowLeft, Minus, Plus } from 'lucide-react'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CardPerforation } from '#/components/ui/card'
import { Label, RequiredMark } from '#/components/ui/label'
import { StatusText } from '#/components/ui/status-text'
import { BuyerSignIn } from '#/modules/event/buyer-sign-in'
import { OrderSessions } from '#/modules/event/order-sessions'
import { priceLabel } from '#/modules/event/price'
import {
  PromoCodeBox,
  PromoCodeForm,
  PromoCodeLine,
  usePromoCode,
} from '#/modules/event/promo-code-box'
import { TicketSwatch } from '#/modules/event/ticket'
import { TicketAttendees } from '#/modules/event/ticket-attendees'
import { admissionText } from '#/modules/event/ticket-date'
import {
  type EventStack,
  hasHistory,
  type PublishedEventPage,
  type TicketOrder,
} from '#/modules/event/ticket-order'
import { TicketPrice } from '#/modules/event/ticket-price'
import { salesText } from '#/modules/event/ticket-sales'
import { formatDay } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

/**
 * Buying tickets in short steps: choosing them, signing in when signed out, then the Attendees,
 * the Event's questions and how to pay. Also says why nothing can be bought, and offers to pay again
 * for an unpaid Checkout. In a preview every control is disabled.
 */
export function BuyTickets({
  page,
  order,
  stack,
  preview,
}: {
  page: PublishedEventPage
  order: TicketOrder
  stack: EventStack
  preview: boolean
}) {
  const { event, viewer } = page
  const { step, isLast, count } = order
  const missing = step === 'sessions' ? order.sessions.missing : 0
  const heading = useRef<HTMLHeadingElement>(null)
  const promoCode = usePromoCode(event, {
    onChange: order.changePrices,
    onRepriced: () => heading.current?.focus(),
  })
  const pending = order.pending || promoCode.pending
  const asksPromoCode =
    step === 'tickets' &&
    order.canChoose &&
    event.sales.state === 'on_sale' &&
    event.offersPromoCode &&
    event.promoCode?.state !== 'working'
  const screen = step === 'signIn' ? order.signIn.screen : step
  const focusedScreen = useRef(screen)
  const refused = order.attendees.refusedTicket !== undefined
  const notOnSale = salesText(event.sales, event.timeZone)
  const total = priceLabel(order.totalCents, event.currency)
  const sellsPaid = event.ticketTypes.some(({ priceCents }) => priceCents > 0)
  const showsRefundPolicy = sellsPaid || !!viewer?.paid

  useEffect(() => {
    if (focusedScreen.current === screen) return
    focusedScreen.current = screen
    heading.current?.closest('dialog')?.scrollTo(0, 0)
    // A refused ticket takes the focus itself.
    if (!refused) heading.current?.focus()
  }, [screen, refused])

  /** Another ticket's Sessions are the same screen, so its top doesn't come into view by itself. */
  function backToTop() {
    if (step !== 'sessions') return
    heading.current?.closest('dialog')?.scrollTo(0, 0)
    heading.current?.focus()
  }

  function title() {
    if (step === 'tickets') return m.events_public_tickets()
    if (step === 'signIn') return order.signIn.title
    if (step === 'sessions') return m.sessions_choose_title()
    return event.namedTickets ? m.registration_who() : m.registration_almost_done()
  }

  function mainLabel() {
    if (order.registering) {
      return order.paid ? m.registration_buying() : m.registration_registering()
    }
    if (notOnSale) return notOnSale
    if (!count) return m.registration_choose()
    if (missing) return m.sessions_pick_more({ count: missing })
    const following = step === 'sessions' ? order.sessions.following : undefined
    if (following) return m.registration_sessions_next({ ticket: following.number })
    if (!isLast) return m.registration_continue({ total })
    if (order.paid) return m.registration_buy({ total })
    return order.repeat ? m.registration_more() : m.registration_register()
  }

  return (
    <section aria-label={m.events_public_tickets()} className="grid grid-cols-[minmax(0,1fr)]">
      <div className="flex items-center gap-2 px-6 pt-5 pb-3">
        {step === 'tickets' ? null : (
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            aria-label={m.registration_back()}
            pending={pending}
            onClick={() => {
              order.back()
              backToTop()
            }}
          >
            <ArrowLeft aria-hidden />
          </Button>
        )}
        <h2 ref={heading} tabIndex={-1} className="min-w-0 flex-1 text-2xl">
          {title()}
        </h2>
        {step === 'tickets' && order.canChoose && order.available.length ? (
          <p className="text-sm text-muted-foreground">
            {m.registration_limit({ limit: maxTicketsPerOrder })}
          </p>
        ) : null}
      </div>
      <output className="sr-only">
        {count
          ? `${m.registration_count({ count })}, ${total}`
          : order.canChoose && order.available.length
            ? m.registration_choose()
            : null}
      </output>
      {step === 'tickets' ? <Standing page={page} order={order} /> : null}
      <p aria-live="polite" className="sr-only">
        {promoCode.announcement}
      </p>
      {step === 'tickets' ? (
        <PromoCodeLine
          event={event}
          order={order}
          hasTickets={!!viewer?.hasTickets}
          change={promoCode}
          pending={pending}
        />
      ) : null}
      {asksPromoCode ? <PromoCodeForm change={promoCode} pending={pending} /> : null}
      {step === 'details' ? (
        <p className="flex justify-between gap-3 px-6 pb-4 text-sm">
          <span className="min-w-0 text-muted-foreground wrap-anywhere">
            {order.lines
              .map(({ type, quantity }) => m.registration_line({ quantity, name: type.name }))
              .join(', ')}
          </span>
          <span className="shrink-0 font-semibold whitespace-nowrap">{total}</span>
        </p>
      ) : null}
      {step === 'signIn' ? (
        <BuyerSignIn
          signIn={order.signIn}
          onDone={() => {
            const [first] = order.lines
            if (first) stack.choose(first.type.id)
          }}
        />
      ) : (
        <form
          className="min-w-0"
          // Its rules are core's; the browser's would let `ada@example` through.
          noValidate
          onSubmit={(submit) => {
            submit.preventDefault()
            order.next()
            if (!isLast) backToTop()
          }}
        >
          {step === 'tickets' ? (
            <TicketTypeList event={event} order={order} stack={stack} preview={preview} />
          ) : step === 'sessions' ? (
            <OrderSessions
              sessions={order.sessions}
              event={event}
              pending={pending}
              onPick={order.clearProblems}
            />
          ) : order.attendees.tickets.length ? (
            <div className="px-6">
              <TicketAttendees
                form={order.attendees}
                refusal={order.attendeeRefusal}
                pending={pending}
                onChange={order.changeAttendee}
                onAnswer={order.answer}
              />
            </div>
          ) : null}
          {asksPromoCode ? <PromoCodeBox change={promoCode} pending={pending} /> : null}
          {order.canChoose && (order.available.length || notOnSale) ? (
            <>
              {step === 'tickets' ? <ForMeOption order={order} pending={pending} /> : null}
              <BuyingOptions order={order} event={event} />
              <div className="grid gap-3 px-6 py-4 max-lg:sticky max-lg:bottom-0 max-lg:z-1 max-lg:border-t max-lg:bg-popover max-lg:pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <OrderError order={order} />
                <Button
                  size="lg"
                  type="submit"
                  disabled={preview || !count || missing > 0}
                  pending={pending}
                >
                  {mainLabel()}
                </Button>
              </div>
            </>
          ) : (
            <div className="px-6 py-4 empty:hidden">
              <OrderError order={order} />
            </div>
          )}
        </form>
      )}
      {step !== 'signIn' && (sellsPaid || showsRefundPolicy) ? (
        <>
          <CardPerforation />
          <div className="space-y-2 px-6 py-5 text-sm text-muted-foreground">
            {sellsPaid ? <p>{m.registration_prices_include_vat()}</p> : null}
            {showsRefundPolicy ? <p>{m.registration_refund_policy()}</p> : null}
          </div>
        </>
      ) : null}
    </section>
  )
}

/** Where the viewer stands before choosing: their tickets and an unpaid Checkout. */
function Standing({
  page: { event, viewer },
  order: { payAgain, pending, needsInvoice, setNeedsInvoice },
}: {
  page: PublishedEventPage
  order: TicketOrder
}) {
  if (!viewer || !hasHistory(viewer)) return null
  const { registered, paymentPending, canResumeCheckout, cancelled, hasTickets } = viewer
  return (
    <div className="space-y-3 px-6 pb-4 text-sm">
      {hasTickets ? <TicketsLink slug={event.slug} registered={registered} /> : null}
      {paymentPending ? (
        <>
          <StatusLine
            title={m.registration_payment_pending()}
            status={<StatusText variant="paymentPending" />}
            action={
              canResumeCheckout ? (
                <Button pending={pending} onClick={payAgain.start}>
                  {payAgain.isPending
                    ? m.registration_starting_again()
                    : m.registration_pay_again()}
                </Button>
              ) : null
            }
          />
          {canResumeCheckout ? (
            <InvoiceOption checked={needsInvoice} onChange={setNeedsInvoice} />
          ) : null}
        </>
      ) : null}
      {cancelled ? (
        <StatusLine
          title={m.registration_cancelled()}
          status={<StatusText variant="cancelled" />}
        />
      ) : null}
    </div>
  )
}

export function TicketsLink({ slug, registered }: { slug: string; registered: boolean }) {
  return (
    <p className="font-semibold">
      {registered ? (
        <>
          <span>{m.registration_registered()}</span> ·{' '}
        </>
      ) : null}
      <Link to="/my-tickets" search={{ event: slug }}>
        {m.registration_view_tickets()}
      </Link>
    </p>
  )
}

/** What the last step asks before paying, and whom each ticket goes to. */
function BuyingOptions({
  order: {
    isLast,
    count,
    paid,
    terms,
    needsInvoice,
    setNeedsInvoice,
    asksDetails,
    asksRestLater,
    repeat,
    forMe,
  },
  event: { namedTickets, detailsLastDay, detailsClosed },
}: {
  order: TicketOrder
  event: PublishedEventPage['event']
}) {
  if (!isLast) return null
  const hint = namedTickets
    ? m.registration_named_hint()
    : repeat && !forMe
      ? m.registration_all_unnamed_hint()
      : count > 1
        ? m.registration_unnamed_hint()
        : null
  const day = detailsLastDay && formatDay(detailsLastDay, 'long')
  const later = detailsClosed
    ? m.registration_details_final()
    : day
      ? m.registration_details_until({ day })
      : m.registration_details_until_end()
  if (!hint && !paid && !asksDetails) return null
  return (
    <div className="grid gap-3 px-6 pt-4">
      {asksDetails ? (
        <p className="text-sm text-muted-foreground">
          {asksRestLater ? `${m.registration_answers_later()} ` : null}
          {later}
        </p>
      ) : null}
      {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
      {terms ? <TermsOption terms={terms} /> : null}
      {paid ? <InvoiceOption checked={needsInvoice} onChange={setNeedsInvoice} /> : null}
    </div>
  )
}

function ForMeOption({
  order: { forMe, setForMe, count },
  pending,
}: {
  order: TicketOrder
  pending: boolean
}) {
  if (forMe === null) return null
  return (
    <div className="px-6 pt-4">
      <Label>
        <input
          type="checkbox"
          checked={forMe}
          aria-disabled={pending || undefined}
          onChange={(change) => {
            if (!pending) setForMe(change.target.checked)
          }}
        />
        {m.registration_for_me({ count })}
      </Label>
    </div>
  )
}

function OrderError({ order: { error } }: { order: TicketOrder }) {
  if (!error) return null
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <span className="wrap-anywhere">{error}</span>
      </AlertDescription>
    </Alert>
  )
}

function TicketTypeList({
  event,
  order: { quantities, count, pending, setQuantity },
  stack,
  preview,
}: {
  event: PublishedEventPage['event']
  order: TicketOrder
  stack: EventStack
  preview: boolean
}) {
  const group = useId()
  return (
    <div role="radiogroup" aria-label={m.ticket_types_title()}>
      <ul className="divide-y border-y">
        {event.ticketTypes.map((ticketType) => {
          const quantity = quantities[ticketType.id]
          return (
            <TicketTypeRow
              key={ticketType.id}
              ticketType={ticketType}
              event={event}
              group={group}
              chosen={ticketType === stack.chosen}
              inOrder={!!quantity}
              onChoose={() => stack.choose(ticketType.id)}
            >
              {quantity === undefined ? null : (
                <QuantityStepper
                  name={ticketType.name}
                  value={quantity}
                  max={Math.min(ticketType.maxQuantity, maxTicketsPerOrder - count + quantity)}
                  pending={pending}
                  disabled={preview}
                  onChange={(value) => setQuantity(ticketType.id, value)}
                />
              )}
            </TicketTypeRow>
          )
        })}
      </ul>
    </div>
  )
}

/** A Ticket Type in the list, its look beside its name. Pressing it anywhere brings its ticket to the front. */
function TicketTypeRow({
  ticketType,
  event: { currency, startsAt, endsAt, timeZone },
  group,
  chosen,
  inOrder,
  onChoose,
  children,
}: {
  ticketType: PublishedEventPage['event']['ticketTypes'][number]
  event: PublishedEventPage['event']
  group: string
  chosen: boolean
  inOrder: boolean
  onChoose: () => void
  children: ReactNode
}) {
  const { name, description, look, sales, admits } = ticketType
  const admission = admissionText(admits, { startsAt, endsAt, timeZone })
  const notOnSale = salesText(sales, timeZone)
  // The others are too long to stand beside the price.
  const isShort = sales.state === 'sold_out' || sales.state === 'ended'
  return (
    <li
      className={`relative grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 px-6 py-3.5 text-sm has-[[type=radio]:focus-visible]:outline-2 has-[[type=radio]:focus-visible]:-outline-offset-2 has-[[type=radio]:focus-visible]:outline-ring ${inOrder ? 'bg-primary/12' : ''}`}
    >
      <TicketSwatch look={look} faded={notOnSale !== null} />
      <div className="min-w-0 wrap-anywhere">
        <label
          className={`cursor-pointer text-[15px] font-semibold after:absolute after:inset-0 ${notOnSale ? 'text-muted-foreground' : ''}`}
        >
          <input
            type="radio"
            name={group}
            // In no form, or Enter on it would send the Order.
            form=""
            checked={chosen}
            onChange={onChoose}
            className="sr-only"
          />
          {name}
        </label>
        {admission ? <p>{admission}</p> : null}
        {description ? (
          <p className="whitespace-pre-line text-muted-foreground">{description}</p>
        ) : null}
        {notOnSale && !isShort ? <p className="font-semibold">{notOnSale}</p> : null}
      </div>
      <p
        className={`text-right text-lg last:col-span-2 font-bold tracking-[-0.02em] ${notOnSale ? 'text-muted-foreground' : ''}`}
      >
        <TicketPrice ticketType={ticketType} currency={currency} stacked />
      </p>
      {/* Above the label, which covers the row. */}
      {children ? <div className="relative">{children}</div> : null}
      {notOnSale && isShort ? (
        <p className="font-semibold text-muted-foreground">{notOnSale}</p>
      ) : null}
    </li>
  )
}

function QuantityStepper({
  name,
  value,
  max,
  pending,
  disabled,
  onChange,
}: {
  name: string
  value: number
  max: number
  pending: boolean
  disabled: boolean
  onChange: (value: number) => void
}) {
  const step = (by: 1 | -1, label: string, icon: ReactNode) => {
    const next = value + by
    const reached = next < 0 || next > max
    return (
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={label}
        disabled={disabled}
        pending={pending}
        // Not `disabled`, which would drop the focus of whoever pressed it to get here.
        aria-disabled={reached}
        onClick={() => onChange(next)}
      >
        {icon}
      </Button>
    )
  }
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset can't be labelled without a legend.
    <div
      role="group"
      aria-label={m.registration_quantity_for({ name })}
      className="flex items-center gap-1"
    >
      {step(-1, m.registration_quantity_less({ name }), <Minus aria-hidden />)}
      <span className="w-6 text-center text-base font-semibold tabular-nums">{value}</span>
      {step(1, m.registration_quantity_more({ name }), <Plus aria-hidden />)}
    </div>
  )
}

/** A Registration state: what it means for the viewer, its status and what they can do. */
function StatusLine({
  title,
  status,
  action,
}: {
  title: string
  status: ReactNode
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

function TermsOption({ terms }: { terms: NonNullable<TicketOrder['terms']> }) {
  const errorId = useId()
  return (
    <div className="space-y-1">
      <Label>
        <input
          ref={terms.box}
          type="checkbox"
          required
          checked={terms.accepted}
          aria-invalid={terms.missing || undefined}
          aria-describedby={terms.missing ? errorId : undefined}
          onChange={(change) => terms.accept(change.target.checked)}
        />
        <span>
          {m.registration_terms_accept()}{' '}
          <a href={terms.url} target="_blank" rel="noreferrer">
            {m.registration_terms_link()}
          </a>
          <RequiredMark />
        </span>
      </Label>
      {terms.missing ? (
        <p id={errorId} className="text-sm text-destructive">
          {m.registration_terms_missing()}
        </p>
      ) : null}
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
