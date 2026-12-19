import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import type { Attendee, Event } from '@venuta/core'
import { useMemo } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { StatusText } from '#/components/ui/status-text'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import {
  attendeeName,
  attendeeStatus,
  canCancelAttendee,
  paymentLabel,
} from '#/modules/event/attendee-status'
import {
  eventQuery,
  eventRegistrationsQuery,
  publishedEventQuery,
} from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import { formatInZone } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

const features = tableFeatures({})
const column = createColumnHelper<typeof features, Attendee>()
const noAttendees: Attendee[] = []

/**
 * The Event's Registrations, newest first, each with its Ticket Type, its Buyer unless they
 * hold it, its status, price and where its payment stands after refunds made in Stripe, with
 * the active count against capacity and how many paid Orders still need a refund. Every
 * Member sees it; owners and admins (`canCancel`) cancel one and get the Stripe link of each
 * one needing a refund, and of each invoice whose refund should have a credit note.
 */
export function AttendeeList({
  orgSlug,
  event,
  canCancel,
}: {
  orgSlug: string
  event: Event
  canCancel: boolean
}) {
  const registrations = useInfiniteQuery(eventRegistrationsQuery(orgSlug, event.shortCode))
  const pages = registrations.data?.pages
  const data = useMemo(() => pages?.flatMap((page) => page.items) ?? noAttendees, [pages])
  // Every page counts the whole Event; the first is always loaded.
  const needsRefundCount = pages?.[0]?.needsRefundCount ?? 0
  const { shortCode, timeZone, currency } = event
  const columns = useMemo(
    () =>
      column.columns([
        column.accessor('name', {
          header: () => m.attendees_name(),
          cell: ({ row: { original } }) => (
            <>
              {attendeeName(original)}
              {original.buyer ? (
                <p className="max-w-52 text-sm whitespace-normal text-muted-foreground wrap-anywhere">
                  {m.attendees_buyer(original.buyer)}
                </p>
              ) : null}
            </>
          ),
        }),
        column.accessor('ticketType', { header: () => m.attendees_ticket_type() }),
        column.accessor('email', { header: () => m.attendees_email() }),
        column.display({
          id: 'status',
          header: () => m.attendees_status(),
          cell: ({ row: { original } }) => (
            <>
              <StatusText variant={attendeeStatus(original)} />
              <p className="text-sm text-muted-foreground">
                {'unclaimed' in original ? m.attendees_unclaimed() : m.attendees_claimed()}
              </p>
            </>
          ),
        }),
        column.accessor('priceCents', {
          header: () => m.attendees_price(),
          cell: ({ getValue }) => priceLabel(getValue(), currency),
        }),
        column.display({
          id: 'payment',
          header: () => m.attendees_payment(),
          cell: ({ row }) => {
            const name = attendeeName(row.original)
            const { payment, paymentUrl, invoiceUrl, checkCreditNote } = row.original
            const label = paymentLabel(payment, currency)
            // Only owners and admins get `paymentUrl` and `invoiceUrl`.
            const refundLink = payment?.status === 'needs_refund' && paymentUrl
            if (!refundLink && !checkCreditNote) return label
            return (
              <span className="flex flex-col gap-1">
                <span className="flex gap-2">
                  {label}
                  {refundLink ? (
                    <a
                      href={paymentUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={m.attendees_payment_open_in_stripe_label({ name })}
                      className="underline"
                    >
                      {m.attendees_payment_open_in_stripe()}
                    </a>
                  ) : null}
                </span>
                {checkCreditNote ? (
                  <span className="flex gap-2">
                    {m.attendees_payment_check_credit_note()}
                    {invoiceUrl ? (
                      <a
                        href={invoiceUrl}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={m.attendees_payment_open_invoice_label({ name })}
                        className="underline"
                      >
                        {m.attendees_payment_open_invoice()}
                      </a>
                    ) : null}
                  </span>
                ) : null}
              </span>
            )
          },
        }),
        column.accessor('registeredAt', {
          header: () => m.attendees_registered_at(),
          cell: ({ getValue }) => formatInZone(getValue(), timeZone),
        }),
        ...(canCancel
          ? [
              column.display({
                id: 'actions',
                header: () => <span className="sr-only">{m.attendees_actions()}</span>,
                cell: ({ row }) =>
                  row.original.checkedIn ? (
                    <p className="max-w-32 text-sm whitespace-normal text-muted-foreground">
                      {m.attendees_checked_in()}
                    </p>
                  ) : canCancelAttendee(row.original.status) ? (
                    <CancelAttendee orgSlug={orgSlug} code={shortCode} attendee={row.original} />
                  ) : null,
              }),
            ]
          : []),
      ]),
    [orgSlug, shortCode, timeZone, currency, canCancel],
  )
  const table = useTable({ features, columns, data, getRowId: (row) => row.id })

  return (
    <section className="space-y-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-2xl">{m.attendees_title()}</h2>
        <p className="text-sm text-muted-foreground">
          {event.capacity === null
            ? m.attendees_count({ registered: event.registeredCount })
            : m.attendees_count_of({ registered: event.registeredCount, capacity: event.capacity })}
        </p>
      </header>
      {needsRefundCount > 0 ? (
        <p className="text-sm font-medium">
          {m.attendees_needs_refund_count({ count: needsRefundCount })}
        </p>
      ) : null}
      {registrations.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
        </Alert>
      ) : null}
      {pages && data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{m.attendees_empty()}</p>
      ) : null}
      {data.length ? (
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      <LoadMore query={registrations} />
    </section>
  )
}

/**
 * Cancels one attendee's Registration once the organizer confirms, saying whom it emails:
 * the Attendee of a named ticket, else its Buyer. For a paid one the confirm says to refund
 * in Stripe and links to the payment there.
 */
function CancelAttendee({
  orgSlug,
  code,
  attendee,
}: {
  orgSlug: string
  code: string
  attendee: Attendee
}) {
  const name = attendeeName(attendee)
  const queryClient = useQueryClient()
  const cancel = useMutation(
    orpc.event.cancelAttendeeRegistration.mutationOptions({
      // On failure too: the list may be stale, e.g. the attendee already cancelled.
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({
            queryKey: eventRegistrationsQuery(orgSlug, code).queryKey,
          }),
          queryClient.invalidateQueries({ queryKey: eventQuery(orgSlug, code).queryKey }),
          queryClient.invalidateQueries({ queryKey: publishedEventQuery(code).queryKey }),
        ]),
    }),
  )

  return (
    <ConfirmCancel
      trigger={
        <Button variant="outline" size="sm" aria-label={m.attendees_cancel_label({ name })}>
          {m.attendees_cancel()}
        </Button>
      }
      title={m.attendees_cancel_title({ name })}
      description={[
        attendee.email
          ? m.attendees_cancel_description({ name, email: attendee.email })
          : attendee.buyer
            ? m.attendees_cancel_buyer(attendee.buyer)
            : null,
        attendee.priceCents > 0 ? m.attendees_cancel_refund({ name }) : m.attendees_cancel_free(),
      ].filter((paragraph) => paragraph !== null)}
      keepLabel={m.attendees_cancel_keep()}
      confirmLabel={m.attendees_cancel_confirm()}
      pendingLabel={m.attendees_cancelling()}
      mutation={cancel}
      onConfirm={(close) =>
        cancel.mutate({ orgSlug, code, registrationId: attendee.id }, { onSuccess: close })
      }
    >
      {attendee.paymentUrl ? (
        <a
          href={attendee.paymentUrl}
          target="_blank"
          rel="noreferrer"
          className="text-sm underline"
        >
          {m.attendees_cancel_open_payment()}
        </a>
      ) : null}
    </ConfirmCancel>
  )
}
