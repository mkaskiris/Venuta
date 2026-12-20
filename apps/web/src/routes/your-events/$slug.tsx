import { isDefinedError } from '@orpc/client'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Navigate, notFound, redirect } from '@tanstack/react-router'
import { shortCodeOf } from '@venuta/core/rules'
import { useId, useState } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardPerforation } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import {
  invalidateRegistration,
  publishedEventQuery,
  ticketCodesQuery,
  ticketsQuery,
} from '#/modules/event/event.queries'
import { ticketCode } from '#/modules/event/ticket-code'
import { formatInZone } from '#/modules/event/wall-clock'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export const Route = createFileRoute('/your-events/$slug')({
  ssr: 'data-only',
  validateSearch: (search): { orderId?: string } =>
    typeof search.orderId === 'string' && search.orderId && search.orderId.length <= 100
      ? { orderId: search.orderId }
      : {},
  loaderDeps: ({ search: { orderId } }) => ({ orderId }),
  loader: async ({ context, params: { slug }, deps, location }) => {
    const code = shortCodeOf(slug)
    if (!code) throw notFound()
    const page = await context.queryClient
      .fetchQuery({ ...ticketsQuery(code, deps.orderId), staleTime: 0 })
      .catch((error) => {
        if (isCode(error, 'UNAUTHORIZED')) throw toSignIn(location)
        if (isCode(error, 'NOT_FOUND')) throw notFound()
        throw error
      })
    // Reading the tickets may have claimed one, which the Event page shows.
    void context.queryClient.invalidateQueries({
      queryKey: publishedEventQuery(code).queryKey,
      refetchType: 'none',
    })
    if (page.event.slug !== slug)
      throw redirect({
        to: '/your-events/$slug',
        params: { slug: page.event.slug },
        search: deps.orderId ? { orderId: deps.orderId } : {},
        replace: true,
      })
    return { code }
  },
  component: TicketsPage,
})

function TicketsPage() {
  const { code } = Route.useLoaderData()
  const { orderId } = Route.useSearch()
  const { data } = useSuspenseQuery({
    ...ticketsQuery(code, orderId),
    refetchInterval: (query) => (query.state.data?.checkout?.status === 'pending' ? 1500 : false),
  })
  const { event, tickets, joinLink, checkout, supportEmail, invoices } = data
  const { slug, location, timeZone } = event
  if (checkout?.status === 'cancelled')
    return <Navigate to="/events/$slug" params={{ slug }} replace />
  const canEdit = new Date(event.startsAt).getTime() > Date.now()
  const orders = [...new Set(tickets.map((ticket) => ticket.orderId).filter((id) => id !== null))]
  const paid = tickets.some((ticket) => ticket.priceCents > 0 && !ticket.cancelled)
  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-8">
      {checkout?.status === 'pending' ? (
        // Only Stripe's return after paying names the Order; on any other visit it may be unpaid.
        <output className="block">
          {orderId ? m.registration_confirming() : m.registration_payment_unfinished()}
        </output>
      ) : null}
      {tickets.length ? (
        <Card>
          <CardContent>
            <section aria-label={m.events_public_tickets()}>
              <YourTickets
                key={tickets.map((ticket) => ticket.id).join()}
                tickets={tickets}
                orders={orders}
                code={code}
                canEdit={canEdit}
                inPerson={
                  location.kind === 'in_person' && new Date(event.endsAt).getTime() > Date.now()
                }
              />
            </section>
          </CardContent>
          <CardPerforation />
          <CardContent className="space-y-3">
            <h2 className="text-2xl wrap-anywhere">{event.title}</h2>
            {event.status === 'cancelled' ? (
              <p className="font-semibold">{m.events_status_cancelled()}</p>
            ) : null}
            <p>
              {formatInZone(event.startsAt, timeZone)} – {formatInZone(event.endsAt, timeZone)}
            </p>
            {location.kind === 'in_person' ? (
              <p className="whitespace-pre-line wrap-anywhere">
                {location.venueName}
                <br />
                {location.address}
              </p>
            ) : joinLink ? (
              <a className="wrap-anywhere" href={joinLink} target="_blank" rel="noreferrer">
                {joinLink}
              </a>
            ) : (
              <p>{m.events_location_online()}</p>
            )}
            {paid && canEdit ? <p>{m.registration_paid_cancel()}</p> : null}
            {paid ? <p>{m.registration_refund_policy()}</p> : null}
            {supportEmail ? (
              <p className="wrap-anywhere">
                {m.registration_support()} <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
              </p>
            ) : null}
            {invoices.map(({ orderId, registrationId }) => (
              <p key={orderId}>
                {m.registration_order_invoice({ number: orders.indexOf(orderId) + 1 })} ·{' '}
                <Link
                  to="/registrations/$registrationId/invoice"
                  params={{ registrationId }}
                  preload={false}
                  target="_blank"
                >
                  {m.registration_invoice_view()}
                </Link>
              </p>
            ))}
          </CardContent>
        </Card>
      ) : checkout?.status === 'pending' ? null : (
        <p>{m.registration_empty()}</p>
      )}
      <Link to="/events/$slug" params={{ slug }}>
        {m.registration_email_view()}
      </Link>
    </main>
  )
}

type YourTicket = Awaited<ReturnType<typeof client.event.getTickets>>['tickets'][number]

/**
 * The viewer's tickets. Until the Event starts, the Buyer names or renames an unclaimed one,
 * and cancels any free one; an attendee cancels their own free one. A checked-in one is locked.
 * At an in-person Event, each one its holder may show at the door has its QR code, which only
 * the browser fetches, so no server-rendered page holds one.
 */
function YourTickets({
  tickets,
  orders,
  code,
  canEdit,
  inPerson,
}: {
  tickets: YourTicket[]
  orders: string[]
  code: string
  canEdit: boolean
  inPerson: boolean
}) {
  const [editing, setEditing] = useState<string | null>(null)
  // A Reload remounts the form with the refetched ticket and its version.
  const [loads, setLoads] = useState(0)
  const { data: codes } = useQuery({
    ...ticketCodesQuery(code),
    enabled: inPerson && tickets.some((ticket) => !ticket.cancelled),
    staleTime: 0,
    gcTime: 0,
  })
  const tokenOf = (ticket: YourTicket) =>
    inPerson && !ticket.cancelled
      ? (codes?.find((seat) => seat.id === ticket.id)?.checkInToken ?? null)
      : null
  return (
    <div className="space-y-2">
      <h1 className="text-2xl">{m.registration_your_tickets()}</h1>
      {tickets.some(tokenOf) ? (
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
            {orders.length > 1 &&
            ticket.orderId &&
            tickets[index - 1]?.orderId !== ticket.orderId ? (
              <p className="font-semibold">
                {m.registration_order_invoice({ number: orders.indexOf(ticket.orderId) + 1 })}
              </p>
            ) : null}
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
                !ticket.cancelled &&
                ticket.priceCents === 0 &&
                !ticket.checkedIn &&
                editing !== ticket.id ? (
                  <CancelTicket code={code} ticket={ticket} />
                ) : null}
              </span>
            </div>
            {ticket.cancelled ? (
              <p className="font-medium">{m.registration_ticket_cancelled()}</p>
            ) : ticket.checkedIn ? (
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
  const { orderId } = Route.useSearch()
  const conflict = isDefinedError(save.error) && save.error.code === 'REGISTRATION_CONFLICT'
  const reload = useMutation({
    mutationFn: () => queryClient.fetchQuery({ ...ticketsQuery(code, orderId), staleTime: 0 }),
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
