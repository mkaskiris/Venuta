import { isDefinedError } from '@orpc/client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { QrCode } from 'lucide-react'
import { useId, useState } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { EmailField } from '#/components/email-field'
import { TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { errorMessage } from '#/lib/orpc-errors'
import { invalidateRegistration, ticketsQuery } from '#/modules/event/event.queries'
import { TicketSwatch } from '#/modules/event/ticket'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

/** The signed-in Person's tickets for one Event, as My tickets gets them. */
export type TicketsPage = Awaited<ReturnType<typeof client.event.getTickets>>

export type YourTicket = TicketsPage['tickets'][number]

/**
 * The viewer's tickets for one Event, a row each. Until the Event ends, the Buyer names or renames
 * an unclaimed one, and cancels any free one; an attendee cancels their own free one. A checked-in
 * one is locked. Pressing one of `withCode` shows its QR code. `atDoor` is whether the Event has
 * codes at all, for the ones only their holder can show.
 */
export function EventTickets({
  tickets,
  code,
  orderId,
  canEdit,
  atDoor,
  withCode,
  shown,
  onShow,
}: {
  tickets: YourTicket[]
  code: string
  orderId: string | undefined
  canEdit: boolean
  atDoor: boolean
  withCode: YourTicket[]
  /** The ticket whose QR code shows now. */
  shown: YourTicket | null
  onShow: (ticket: YourTicket) => void
}) {
  const [editing, setEditing] = useState<string | null>(null)
  // A Reload remounts the form with the refetched ticket and its version.
  const [loads, setLoads] = useState(0)
  const orders = ordersOf(tickets)
  return (
    <ol className="grid gap-2 text-sm">
      {tickets.map((ticket, index) => {
        const isEditing = canEdit && ticket.edit !== null && editing === ticket.id
        const text = (
          <>
            <TicketSwatch look={ticket.look} soldOut={ticket.cancelled} />
            <span className="min-w-0 flex-1 wrap-anywhere">
              <span className="block text-[15px] font-semibold">{holderOf(ticket)}</span>{' '}
              <span className="block text-muted-foreground">
                <span>{ticket.ticketType}</span>
                {!ticket.own && ticket.attendeeName !== null ? (
                  <>
                    {' · '}
                    <span>{ticket.claimed ? m.attendees_claimed() : m.attendees_unclaimed()}</span>
                  </>
                ) : null}
              </span>{' '}
              {ticket.cancelled ? (
                <span className="block font-medium">{m.registration_ticket_cancelled()}</span>
              ) : ticket.checkedIn ? (
                <span className="block text-muted-foreground">
                  {m.registration_ticket_checked_in()}
                </span>
              ) : null}{' '}
              {atDoor && !ticket.cancelled && !ticket.own && ticket.claimed ? (
                <span className="block text-muted-foreground">
                  {m.my_tickets_holder_has_code({ name: holderOf(ticket) })}
                </span>
              ) : null}
            </span>
          </>
        )
        return (
          <li key={ticket.id}>
            {orders.length > 1 &&
            ticket.orderId &&
            tickets[index - 1]?.orderId !== ticket.orderId ? (
              <p className="pt-2 pb-1 font-semibold">
                {m.registration_order_invoice({ number: orders.indexOf(ticket.orderId) + 1 })}
              </p>
            ) : null}
            <div
              className={`rounded-md border ${shown === ticket ? 'border-primary bg-accent' : 'bg-card'}`}
            >
              <div className="flex flex-wrap items-center gap-x-2">
                {withCode.includes(ticket) ? (
                  <button
                    type="button"
                    aria-pressed={shown === ticket}
                    onClick={() => onShow(ticket)}
                    className="flex min-w-48 flex-1 cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 text-left"
                  >
                    {text}
                    <QrCode aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                    <span className="sr-only">{m.my_tickets_show_code()}</span>
                  </button>
                ) : (
                  <div className="flex min-w-48 flex-1 items-center gap-3 px-3 py-2.5">{text}</div>
                )}
                {isEditing || !canEdit ? null : (
                  <div className="ml-auto flex gap-2 not-empty:px-3 not-empty:py-2.5 sm:not-empty:pl-0">
                    {ticket.edit ? (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={m.registration_ticket_edit_label({ type: ticket.ticketType })}
                        onClick={() => setEditing(ticket.id)}
                      >
                        {m.registration_ticket_edit()}
                      </Button>
                    ) : null}
                    {!ticket.cancelled && ticket.priceCents === 0 && !ticket.checkedIn ? (
                      <CancelTicket code={code} ticket={ticket} />
                    ) : null}
                  </div>
                )}
              </div>
              {isEditing && ticket.edit ? (
                <div className="border-t px-3 py-2">
                  <AttendeeForm
                    key={loads}
                    code={code}
                    orderId={orderId}
                    ticket={ticket}
                    edit={ticket.edit}
                    onReload={() => setLoads(loads + 1)}
                    onClose={() => setEditing(null)}
                  />
                </div>
              ) : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** The Orders the viewer placed, first placed first. */
export function ordersOf(tickets: YourTicket[]) {
  return [...new Set(tickets.map((ticket) => ticket.orderId).filter((id) => id !== null))]
}

export function holderOf(ticket: YourTicket) {
  return ticket.own ? m.registration_yours() : (ticket.attendeeName ?? m.attendees_unnamed())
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
          size="sm"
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
  orderId,
  ticket,
  edit,
  onReload,
  onClose,
}: {
  code: string
  orderId: string | undefined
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
    mutationFn: () => queryClient.fetchQuery({ ...ticketsQuery(code, orderId), staleTime: 0 }),
    onSuccess: onReload,
  })
  const error = conflict ? null : errorMessage(save.error)
  return (
    <form
      className="grid gap-2 py-2"
      onSubmit={(submit) => {
        submit.preventDefault()
        save.mutate({ code, registrationId: ticket.id, version, attendee })
      }}
    >
      <div className="grid min-w-0 gap-4">
        <TextField
          name={`${id}-name`}
          label={m.attendees_name()}
          required
          pattern=".*\S.*"
          maxLength={100}
          autoComplete="off"
          // `disabled` would drop the focus of whoever pressed Enter in it.
          readOnly={save.isPending}
          value={attendee.name}
          onChange={(change) => setAttendee({ ...attendee, name: change.target.value })}
        />
        <EmailField
          name={`${id}-email`}
          label={m.attendees_email()}
          required
          maxLength={254}
          autoComplete="off"
          readOnly={save.isPending}
          value={attendee.email}
          onChange={(change) => setAttendee({ ...attendee, email: change.target.value })}
        />
        <p className="text-muted-foreground">{m.registration_ticket_edit_hint()}</p>
      </div>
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
              pending={reload.isPending}
              onClick={() => reload.mutate()}
            >
              {m.events_reload()}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" pending={save.isPending || conflict}>
          {save.isPending ? m.registration_ticket_saving() : m.registration_ticket_save()}
        </Button>
        <Button type="button" variant="ghost" size="sm" pending={save.isPending} onClick={onClose}>
          {m.registration_ticket_edit_cancel()}
        </Button>
      </div>
    </form>
  )
}
